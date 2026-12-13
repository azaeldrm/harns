// Speech encoders on the phone's NPU through ONNX Runtime's QNN provider (libharnsvoice_npu.so, arm64 only):
//  - Whisper large-v3-turbo: Qualcomm's precompiled w8a16 encoder (encoder.onnx, uint16 mel -> uint8 cross K/V).
//  - Cohere Transcribe 2.0 (2B): flat shared-weights w8a16 ONNX bundle (single 30s window b3, b3_part<p>.onnx
//    referencing part<p>.weights.data), compiled on the phone at first use into cached QNN EPContext binaries
//    (ep.context_enable=1, enable_htp_fp16_precision=1, no CPU fallback) and kept permanently resident (matching
//    Whisper on the NPU); audio over 30s is chunked in transcribe.cpp into <=30s pieces without window reloads.
// Built as its own library so plain Whisper never loads libonnxruntime.so. Never falls back to CPU
// silently: failures return false so Session falls back explicitly and records it.
#include <android/log.h>
#include <jni.h>

#include <algorithm>
#include <atomic>
#include <cctype>
#include <chrono>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <filesystem>
#include <fstream>
#include <map>
#include <memory>
#include <mutex>
#include <stdexcept>
#include <string>
#include <unordered_map>
#include <utility>
#include <vector>

#include "onnxruntime_cxx_api.h"

namespace fs = std::filesystem;

namespace {

constexpr int kMels = 128;
constexpr int kFrames = 3000;
constexpr int kLayers = 4;
constexpr int kHeads = 20;
constexpr int kDim = 64;
constexpr int kDModel = kHeads * kDim;
constexpr int kT = 1500;

// Quantization constants from Qualcomm's Whisper-Large-V3-Turbo-Quantized w8a16 metadata.json (v0.68.0).
constexpr float kInScale = 0.00004746108970721252f;
constexpr int kInZero = 31605;
constexpr int kOutZero = 128;
constexpr float kScaleK[kLayers] = {
    0.12609827518463135f, 0.07086604833602905f, 0.06425176560878754f, 0.04914793744683266f,
};
constexpr float kScaleV[kLayers] = {
    0.022534141317009926f, 0.01209748163819313f, 0.015134074725210667f, 0.029431624338030815f,
};

// Additive attention mask value for padded keys in Cohere 2B ONNX buckets (p3-contract.md).
constexpr float kCohereAttnMaskNeg = -200.0f;

uint16_t fp32_to_fp16(float x) {
    __fp16 h = static_cast<__fp16>(x);
    uint16_t bits;
    std::memcpy(&bits, &h, sizeof(bits));
    return bits;
}

float fp16_to_fp32(uint16_t bits) {
    __fp16 h;
    std::memcpy(&h, &bits, sizeof(h));
    return static_cast<float>(h);
}

// ONNX Runtime keeps one environment per process; creating it once avoids repeated global init/teardown across reloads.
Ort::Env &shared_env() {
    static std::mutex mu;
    static std::unique_ptr<Ort::Env> env;
    std::lock_guard<std::mutex> lock(mu);
    if (!env) {
        env = std::make_unique<Ort::Env>(ORT_LOGGING_LEVEL_WARNING, "harns-voice");
        env->DisableTelemetryEvents();
    }
    return *env;
}

std::string jstring_to_utf8(JNIEnv *env, jstring s) {
    if (!s) return {};
    const char *chars = env->GetStringUTFChars(s, nullptr);
    if (!chars) return {};
    std::string out(chars);
    env->ReleaseStringUTFChars(s, chars);
    return out;
}

// ─── Whisper NPU encoder ───

struct NpuEncoder {
    std::unique_ptr<Ort::Session> session;
    std::vector<uint16_t> in;
    uint16_t lk[kLayers][256];
    uint16_t lv[kLayers][256];

    NpuEncoder() : in(static_cast<size_t>(kMels) * kFrames) {
        for (int il = 0; il < kLayers; ++il) {
            for (int q = 0; q < 256; ++q) {
                lk[il][q] = fp32_to_fp16((q - kOutZero) * kScaleK[il]);
                lv[il][q] = fp32_to_fp16((q - kOutZero) * kScaleV[il]);
            }
        }
    }
};

// Matches transcribe_whisper_npu_encode_fn in include/transcribe/whisper.h.
// Called on Engine's single worker thread by transcribe.cpp's whisper_run().
bool npu_encode(void *user, const float *mel, int n_mels, int n_frames, int d_model, int n_layer,
                uint16_t *k, uint16_t *v) {
    auto *enc = static_cast<NpuEncoder *>(user);
    if (!enc || !enc->session || !mel || !k || !v) return false;
    if (n_mels != kMels || n_frames != kFrames || d_model != kDModel || n_layer != kLayers) {
        __android_log_print(ANDROID_LOG_WARN, "harns-voice", "npu encode: unexpected model shape (%d, %d, %d, %d)",
                            n_mels, n_frames, d_model, n_layer);
        return false;
    }
    try {
        // transcribe.cpp stores mel as [frames, mels] (mel bins innermost); Qualcomm's encoder wants [1, mels, frames].
        uint16_t *in = enc->in.data();
        for (int t = 0; t < kFrames; ++t) {
            const float *row = mel + static_cast<size_t>(t) * kMels;
            for (int m = 0; m < kMels; ++m) {
                in[static_cast<size_t>(m) * kFrames + t] = static_cast<uint16_t>(
                    std::clamp(std::lround(row[m] / kInScale) + kInZero, 0L, 65535L));
            }
        }
        const int64_t shape[] = {1, kMels, kFrames};
        Ort::MemoryInfo cpu = Ort::MemoryInfo::CreateCpu(OrtArenaAllocator, OrtMemTypeDefault);
        Ort::Value input = Ort::Value::CreateTensor<uint16_t>(cpu, in, enc->in.size(), shape, 3);
        const char *in_name = "input_features";
        const char *out_names[] = {
            "k_cache_cross_0", "v_cache_cross_0", "k_cache_cross_1", "v_cache_cross_1",
            "k_cache_cross_2", "v_cache_cross_2", "k_cache_cross_3", "v_cache_cross_3",
        };
        std::vector<Ort::Value> out = enc->session->Run(Ort::RunOptions{nullptr}, &in_name, &input, 1,
                                                        out_names, 2 * kLayers);
        if (out.size() != static_cast<size_t>(2 * kLayers)) return false;
        const size_t expected = static_cast<size_t>(kHeads) * kDim * kT;
        for (int il = 0; il < kLayers; ++il) {
            if (out[2 * il].GetTensorTypeAndShapeInfo().GetElementCount() != expected ||
                out[2 * il + 1].GetTensorTypeAndShapeInfo().GetElementCount() != expected) {
                __android_log_print(ANDROID_LOG_WARN, "harns-voice", "npu encode: unexpected output tensor size");
                return false;
            }
            const uint8_t *qk = out[2 * il].GetTensorData<uint8_t>();      // [head, 1, dim, time]
            const uint8_t *qv = out[2 * il + 1].GetTensorData<uint8_t>();  // [head, 1, time, dim]
            const uint16_t *lk = enc->lk[il];
            const uint16_t *lv = enc->lv[il];
            uint16_t *dk = k + static_cast<size_t>(il) * kT * kDModel;
            uint16_t *dv = v + static_cast<size_t>(il) * kT * kDModel;
            for (int h = 0; h < kHeads; ++h) {
                for (int t = 0; t < kT; ++t) {
                    const size_t dst = static_cast<size_t>(t) * kDModel + static_cast<size_t>(h) * kDim;
                    const size_t src_v = (static_cast<size_t>(h) * kT + t) * kDim;
                    for (int d = 0; d < kDim; ++d) {
                        dk[dst + d] = lk[qk[(static_cast<size_t>(h) * kDim + d) * kT + t]];
                        dv[dst + d] = lv[qv[src_v + d]];
                    }
                }
            }
        }
        return true;
    } catch (const Ort::Exception &e) {
        __android_log_print(ANDROID_LOG_WARN, "harns-voice", "npu run: %s", e.what());
        return false;
    } catch (...) {
        __android_log_print(ANDROID_LOG_WARN, "harns-voice", "npu run: unknown error");
        return false;
    }
}

// ─── Cohere 2B single-30s on-device QNN compiler + chain runner ───

enum class InputKind { Mel, SubMask, ConvMask, AttnMask, PrevOut };

struct TensorDesc {
    std::string name;
    ONNXTensorElementDataType dtype = ONNX_TENSOR_ELEMENT_DATA_TYPE_UNDEFINED;
    std::vector<int64_t> shape;
    InputKind kind = InputKind::PrevOut;
};

struct CoherePart {
    std::string src_path;
    std::string ctx_path;
    std::unique_ptr<Ort::Session> session;
    std::vector<TensorDesc> inputs;
    std::vector<TensorDesc> outputs;
};

struct CohereBucket {
    std::string name;        // "b3" (30s) or fallback "default"
    std::string label;       // human-readable window label: "30s" or "default"
    std::string src_dir;
    std::string cache_dir;
    int n_mels = kMels;
    int t_mel_bucket = 0;    // 3001 for b3 (30s)
    bool compiled = false;
    bool loaded = false;
    bool sequential = false; // load/run/unload one part at a time if simultaneous load exceeds HTP VA
    std::vector<CoherePart> parts;
};

struct CohereNpuEncoder {
    std::string lib_dir;
    std::vector<CohereBucket> buckets;  // single 30s bucket at index 0
    int active_bucket = -1;
    // Per-dictation telemetry (reset before each transcribe_run; logged once per dictation).
    int dictation_pieces = 0;
    int dictation_window_loads = 0;
    std::vector<double> dictation_enc_ms;
};

static std::atomic<bool> g_cohere_prepare_cancelled{false};

double elapsed_ms(std::chrono::steady_clock::time_point t0) {
    using namespace std::chrono;
    return duration<double, std::milli>(steady_clock::now() - t0).count();
}

std::string bucket_index_label(int bucket_idx) {
    switch (bucket_idx) {
        case 3: return "30s";
        default: return "b" + std::to_string(bucket_idx);
    }
}

struct PrepareProgress {
    JNIEnv *env = nullptr;
    jobject cb = nullptr;
    jmethodID method = nullptr;
    int total_steps = 0;
    int done_steps = 0;

    void report(const std::string &window_label, int part_one_based, int total_parts) const {
        if (!env || !cb || !method) return;
        jstring jwin = env->NewStringUTF(window_label.c_str());
        if (!jwin) return;
        env->CallVoidMethod(cb, method, jwin, static_cast<jint>(part_one_based), static_cast<jint>(total_parts),
                            static_cast<jint>(done_steps), static_cast<jint>(total_steps));
        env->DeleteLocalRef(jwin);
        if (env->ExceptionCheck()) env->ExceptionClear();
    }
};

int subsample_stage_len(int l, int kernel, int stride) {
    const int p = (kernel - 1) / 2;
    const int n = l + 2 * p - kernel;
    const int q = n >= 0 ? n / stride : -((-n + stride - 1) / stride);
    return q + 1;
}

int64_t numel(const std::vector<int64_t> &shape) {
    int64_t n = 1;
    for (int64_t d : shape) {
        if (d <= 0) return -1;
        n *= d;
    }
    return n;
}

int parse_part_index(const std::string &filename) {
    const std::string prefix = "part";
    const std::string suffix = ".onnx";
    if (filename.size() <= prefix.size() + suffix.size()) return -1;
    if (filename.rfind(prefix, 0) != 0) return -1;
    if (filename.compare(filename.size() - suffix.size(), suffix.size(), suffix) != 0) return -1;
    const std::string mid = filename.substr(prefix.size(), filename.size() - prefix.size() - suffix.size());
    if (mid.empty()) return -1;
    for (char c : mid) if (!std::isdigit(static_cast<unsigned char>(c))) return -1;
    return std::stoi(mid);
}

// Parse shared-weights bundle filename "b<bucket>_part<part>.onnx" (e.g. b0_part0.onnx -> bucket 0, part 0).
bool parse_shared_bucket_part(const std::string &filename, int &bucket_idx, int &part_idx) {
    if (filename.size() < 13 || filename[0] != 'b') return false;
    const size_t sep = filename.find("_part");
    if (sep == std::string::npos || sep <= 1) return false;
    const std::string b_str = filename.substr(1, sep - 1);
    for (char c : b_str) if (!std::isdigit(static_cast<unsigned char>(c))) return false;
    const int p = parse_part_index(filename.substr(sep + 1));
    if (p < 0) return false;
    bucket_idx = std::stoi(b_str);
    part_idx = p;
    return true;
}

// Static mel window length for the shared-weights bucket index (b3 = 30s -> 3001).
int bucket_index_mel_frames(int bucket_idx) {
    switch (bucket_idx) {
        case 3: return 3001;
        default: return 0;
    }
}

// Parse legacy bucket directory name "<sec>s" (10s -> 1001, 20s -> 2001, 35s -> 3501); returns 0 if not matching.
int parse_bucket_mel_frames(const std::string &dir_name) {
    if (dir_name.size() < 2 || dir_name.back() != 's') return 0;
    for (size_t i = 0; i + 1 < dir_name.size(); ++i) {
        if (!std::isdigit(static_cast<unsigned char>(dir_name[i]))) return 0;
    }
    const int secs = std::stoi(dir_name.substr(0, dir_name.size() - 1));
    if (secs <= 0 || secs > 600) return 0;
    return secs * 100 + 1;  // 16000 Hz / 160 hop = 100 frames/s, +1 trailing zero frame
}

std::vector<std::string> discover_onnx_parts(const std::string &dir) {
    std::error_code ec;
    if (!fs::is_directory(dir, ec)) return {};
    std::vector<std::pair<int, std::string>> numbered;
    for (const auto &entry : fs::directory_iterator(dir, ec)) {
        if (!entry.is_regular_file(ec)) continue;
        const int idx = parse_part_index(entry.path().filename().string());
        if (idx >= 0) numbered.emplace_back(idx, entry.path().string());
    }
    if (numbered.empty()) return {};
    std::sort(numbered.begin(), numbered.end(), [](const auto &a, const auto &b) { return a.first < b.first; });
    std::vector<std::string> out;
    out.reserve(numbered.size());
    for (size_t i = 0; i < numbered.size(); ++i) {
        if (numbered[i].first != static_cast<int>(i)) return {};
        out.push_back(numbered[i].second);
    }
    return out;
}

// Discover flat shared-weights buckets ("b<k>_part<p>.onnx" referencing "part<p>.weights.data" in the same dir).
std::map<int, std::vector<std::string>> discover_shared_buckets(const std::string &dir) {
    std::error_code ec;
    if (!fs::is_directory(dir, ec)) return {};
    std::map<int, std::vector<std::pair<int, std::string>>> grouped;
    for (const auto &entry : fs::directory_iterator(dir, ec)) {
        if (!entry.is_regular_file(ec)) continue;
        int b = -1, p = -1;
        if (parse_shared_bucket_part(entry.path().filename().string(), b, p)) {
            grouped[b].emplace_back(p, entry.path().string());
        }
    }
    std::map<int, std::vector<std::string>> out;
    for (auto &[b, parts] : grouped) {
        std::sort(parts.begin(), parts.end(), [](const auto &x, const auto &y) { return x.first < y.first; });
        std::vector<std::string> paths;
        paths.reserve(parts.size());
        bool contiguous = !parts.empty();
        for (size_t i = 0; i < parts.size(); ++i) {
            if (parts[i].first != static_cast<int>(i)) { contiguous = false; break; }
            paths.push_back(parts[i].second);
        }
        if (contiguous) out[b] = std::move(paths);
    }
    return out;
}

size_t count_substring_in_file(const fs::path &p, const std::string &needle) {
    std::ifstream in(p, std::ios::binary);
    if (!in) return 0;
    std::string buf(65536, '\0');
    std::string tail;
    size_t count = 0;
    while (in) {
        in.read(buf.data(), static_cast<std::streamsize>(buf.size()));
        const std::streamsize got = in.gcount();
        if (got <= 0) break;
        std::string chunk = tail + std::string(buf.data(), static_cast<size_t>(got));
        size_t pos = 0;
        while ((pos = chunk.find(needle, pos)) != std::string::npos) {
            ++count;
            pos += needle.size();
        }
        tail = chunk.size() >= needle.size() ? chunk.substr(chunk.size() - (needle.size() - 1)) : chunk;
    }
    return count;
}

// Since QNN 2.51 the contexts of these parts are about 1.7x bigger in mode 2, and the four no longer fit together in the
// NPU memory one app gets: mode 3 makes them fit. The cache folder is named by it: CohereNpu.QNN_FINALIZATION_MODE.
constexpr const char *kFinalizationMode = "3";

Ort::SessionOptions make_cohere_qnn_options(const std::string &lib_dir, bool for_compile,
                                            const std::string &ctx_onnx_path = "",
                                            const std::string &ctx_ext_name = "") {
    Ort::SessionOptions so;
    // Strict NPU execution: never silently fall back to CPU EP inside ORT.
    so.AddConfigEntry("session.disable_cpu_ep_fallback", "1");
    if (for_compile) {
        so.AddConfigEntry("ep.context_enable", "1");
        so.AddConfigEntry("ep.context_embed_mode", "0");
        so.AddConfigEntry("ep.context_file_path", ctx_onnx_path.c_str());
        if (!ctx_ext_name.empty()) {
            so.AddConfigEntry("ep.context_model_external_initializers_file_name", ctx_ext_name.c_str());
        }
    }
    std::unordered_map<std::string, std::string> qnn = {
        {"backend_path", lib_dir + "/libQnnHtp.so"},
        {"htp_performance_mode", "burst"},
        // ONNX Runtime 1.29.0 was built against QNN 2.42; harns packages QNN 2.52.
        {"skip_qnn_version_check", "1"},
        // Residual Add/LpNormalization and outlier ff down_proj layers stay float and execute in FP16 on HTP.
        {"enable_htp_fp16_precision", "1"},
    };
    if (for_compile) {
        qnn["htp_graph_finalization_optimization_mode"] = kFinalizationMode;
    }
    so.AppendExecutionProvider("QNN", qnn);
    return so;
}

bool introspect_cohere_part(CoherePart &part, size_t part_idx, Ort::Session &sess) {
    Ort::AllocatorWithDefaultOptions alloc;
    const size_t n_in = sess.GetInputCount();
    const size_t n_out = sess.GetOutputCount();
    part.inputs.clear();
    part.outputs.clear();
    for (size_t i = 0; i < n_in; ++i) {
        TensorDesc td;
        auto name_ptr = sess.GetInputNameAllocated(i, alloc);
        td.name = name_ptr.get();
        Ort::TypeInfo type_info = sess.GetInputTypeInfo(i);
        auto ti = type_info.GetTensorTypeAndShapeInfo();
        td.dtype = ti.GetElementType();
        td.shape = ti.GetShape();
        if (td.name == "mel" || (part_idx == 0 && td.name.find("mel") != std::string::npos)) {
            td.kind = InputKind::Mel;
        } else if (td.name.rfind("sub_mask", 0) == 0) {
            td.kind = InputKind::SubMask;
        } else if (td.name == "conv_mask" || td.name.find("conv_mask") != std::string::npos) {
            td.kind = InputKind::ConvMask;
        } else if (td.name == "attn_mask" || td.name.find("attn_mask") != std::string::npos) {
            td.kind = InputKind::AttnMask;
        } else if (part_idx > 0 && (td.name == "x_in" || td.name == "x" || td.name == "hidden" || td.name == "input" || i == 0)) {
            td.kind = InputKind::PrevOut;
        } else {
            __android_log_print(ANDROID_LOG_WARN, "harns-voice", "cohere npu: part %zu unexpected input '%s'", part_idx, td.name.c_str());
            return false;
        }
        part.inputs.push_back(std::move(td));
    }
    if (n_out < 1) return false;
    for (size_t i = 0; i < n_out; ++i) {
        TensorDesc td;
        auto name_ptr = sess.GetOutputNameAllocated(i, alloc);
        td.name = name_ptr.get();
        Ort::TypeInfo type_info = sess.GetOutputTypeInfo(i);
        auto ti = type_info.GetTensorTypeAndShapeInfo();
        td.dtype = ti.GetElementType();
        td.shape = ti.GetShape();
        part.outputs.push_back(std::move(td));
    }
    return true;
}

void unload_bucket(CohereBucket &b) {
    for (auto &p : b.parts) p.session.reset();
    b.loaded = false;
}

// A part's session from its compiled context. A failure says which part: QNN's own message doesn't.
std::unique_ptr<Ort::Session> load_cohere_part(const CohereBucket &b, size_t i, const std::string &lib_dir) {
    Ort::SessionOptions so = make_cohere_qnn_options(lib_dir, /*for_compile=*/false);
    try {
        return std::make_unique<Ort::Session>(shared_env(), b.parts[i].ctx_path.c_str(), so);
    } catch (const Ort::Exception &e) {
        __android_log_print(ANDROID_LOG_WARN, "harns-voice", "cohere npu load: window=%s part=%zu/%zu failed: %s",
                            b.label.c_str(), i + 1, b.parts.size(), e.what());
        throw;
    }
}

bool bucket_cache_ready(const CohereBucket &b) {
    std::error_code ec;
    if (!fs::is_regular_file(fs::path(b.cache_dir) / ".ready", ec)) return false;
    for (const auto &p : b.parts) {
        if (!fs::is_regular_file(p.ctx_path, ec) || fs::file_size(p.ctx_path, ec) == 0) return false;
    }
    return true;
}

// Compiles one bucket's ONNX parts into QNN EPContext binaries under b.cache_dir.
// Source files in encoderDir (including shared part<p>.weights.data) are never deleted so other buckets can still
// compile on first use. Reports progress per part if `progress` is non-null.
bool compile_cohere_bucket(CohereBucket &b, const std::string &lib_dir, PrepareProgress *progress = nullptr) {
    if (b.compiled || bucket_cache_ready(b)) {
        b.compiled = true;
        if (progress) progress->done_steps += static_cast<int>(b.parts.size());
        return true;
    }
    std::error_code ec;
    fs::create_directories(b.cache_dir, ec);
    if (ec) {
        __android_log_print(ANDROID_LOG_WARN, "harns-voice", "cohere npu: mkdir %s failed", b.cache_dir.c_str());
        return false;
    }
    const fs::path ready_file = fs::path(b.cache_dir) / ".ready";
    fs::remove(ready_file, ec);

    const auto t_win0 = std::chrono::steady_clock::now();
    const int n_parts = static_cast<int>(b.parts.size());
    Ort::Env &ort_env = shared_env();
    for (size_t i = 0; i < b.parts.size(); ++i) {
        if (progress && g_cohere_prepare_cancelled.load()) {
            __android_log_print(ANDROID_LOG_INFO, "harns-voice", "cohere npu compile: cancelled before %s part %zu/%d",
                                b.label.c_str(), i + 1, n_parts);
            return false;
        }
        const fs::path src_p(b.parts[i].src_path);
        const std::string stem = src_p.stem().string();
        const fs::path out_onnx(b.parts[i].ctx_path);
        const std::string ext_name = stem + ".ext.data";
        const fs::path out_ext = fs::path(b.cache_dir) / ext_name;

        // Skip parts that already compiled in an interrupted earlier attempt (resumable compile).
        if (fs::is_regular_file(out_onnx, ec) && fs::file_size(out_onnx, ec) > 0 &&
            count_substring_in_file(out_onnx, "EPContext") > 0) {
            __android_log_print(ANDROID_LOG_INFO, "harns-voice", "cohere npu compile: window=%s part=%zu/%d cached",
                                b.label.c_str(), i + 1, n_parts);
            if (progress) {
                progress->done_steps += 1;
                progress->report(b.label, static_cast<int>(i + 1), n_parts);
            }
            continue;
        }

        if (progress) progress->report(b.label, static_cast<int>(i + 1), n_parts);

        // Remove stale outputs for this part (ORT refuses to overwrite an existing ep.context_file_path).
        fs::remove(out_onnx, ec);
        fs::remove(out_ext, ec);
        for (const auto &entry : fs::directory_iterator(b.cache_dir, ec)) {
            const std::string fn = entry.path().filename().string();
            if (fn.size() >= 4 && fn.compare(fn.size() - 4, 4, ".bin") == 0 &&
                (fn == stem + ".bin" || fn.rfind(stem + "_", 0) == 0)) {
                fs::remove(entry.path(), ec);
            }
        }

        __android_log_print(ANDROID_LOG_INFO, "harns-voice", "cohere npu compile: window=%s part=%zu/%d start (%s)",
                            b.label.c_str(), i + 1, n_parts, src_p.filename().c_str());
        const auto t_part0 = std::chrono::steady_clock::now();
        try {
            Ort::SessionOptions so = make_cohere_qnn_options(lib_dir, /*for_compile=*/true, out_onnx.string(), ext_name);
            // Scoped session so libQnnHtpPrepare compile memory is freed before compiling the next part.
            Ort::Session sess(ort_env, src_p.c_str(), so);
        } catch (const Ort::Exception &e) {
            __android_log_print(ANDROID_LOG_WARN, "harns-voice", "cohere npu compile %s/%s: %s",
                                b.label.c_str(), stem.c_str(), e.what());
            return false;
        }
        if (!fs::is_regular_file(out_onnx, ec) || fs::file_size(out_onnx, ec) == 0 ||
            count_substring_in_file(out_onnx, "EPContext") == 0) {
            __android_log_print(ANDROID_LOG_WARN, "harns-voice", "cohere npu compile %s/%s: missing EPContext output",
                                b.label.c_str(), stem.c_str());
            return false;
        }
        __android_log_print(ANDROID_LOG_INFO, "harns-voice", "cohere npu compile: window=%s part=%zu/%d done compile_ms=%.0f",
                            b.label.c_str(), i + 1, n_parts, elapsed_ms(t_part0));
        if (progress) progress->done_steps += 1;
    }

    const fs::path ready_tmp = fs::path(b.cache_dir) / ".ready.tmp";
    {
        std::ofstream out(ready_tmp, std::ios::binary);
        out << "ok\n";
        if (!out) return false;
    }
    fs::rename(ready_tmp, ready_file, ec);
    if (ec) return false;
    b.compiled = true;
    __android_log_print(ANDROID_LOG_INFO, "harns-voice", "cohere npu compile: window=%s done total_ms=%.0f",
                        b.label.c_str(), elapsed_ms(t_win0));
    return true;
}

bool ensure_cohere_bucket_loaded(CohereNpuEncoder &enc, int bucket_idx, double *out_load_ms = nullptr) {
    if (out_load_ms) *out_load_ms = 0.0;
    if (bucket_idx < 0 || bucket_idx >= static_cast<int>(enc.buckets.size())) return false;
    CohereBucket &b = enc.buckets[bucket_idx];
    if (b.loaded) return true;

    // Keep at most one compiled bucket resident in HTP VA / RAM at a time.
    if (enc.active_bucket >= 0 && enc.active_bucket != bucket_idx) {
        unload_bucket(enc.buckets[enc.active_bucket]);
        enc.active_bucket = -1;
    }

    if (!compile_cohere_bucket(b, enc.lib_dir)) return false;

    const auto t_load0 = std::chrono::steady_clock::now();
    auto load_parts = [&](bool sequential) -> bool {
        unload_bucket(b);
        b.sequential = sequential;
        for (size_t i = 0; i < b.parts.size(); ++i) {
            std::unique_ptr<Ort::Session> sess = load_cohere_part(b, i, enc.lib_dir);
            if (!introspect_cohere_part(b.parts[i], i, *sess)) {
                unload_bucket(b);
                return false;
            }
            if (!sequential) {
                b.parts[i].session = std::move(sess);
            }
        }
        for (const TensorDesc &td : b.parts[0].inputs) {
            if (td.kind == InputKind::Mel) {
                if (td.shape.size() != 3 || td.shape[0] != 1 || td.shape[1] <= 0 || td.shape[2] <= 0) {
                    unload_bucket(b);
                    return false;
                }
                b.n_mels = static_cast<int>(td.shape[1]);
                b.t_mel_bucket = static_cast<int>(td.shape[2]);
                break;
            }
        }
        return b.n_mels > 0 && b.t_mel_bucket > 0;
    };

    try {
        if (load_parts(/*sequential=*/false)) {
            b.loaded = true;
            enc.active_bucket = bucket_idx;
            const double lms = elapsed_ms(t_load0);
            if (out_load_ms) *out_load_ms = lms;
            __android_log_print(ANDROID_LOG_INFO, "harns-voice", "cohere npu load: window=%s load_ms=%.1f",
                                b.label.c_str(), lms);
            return true;
        }
    } catch (const Ort::Exception &e) {
        __android_log_print(ANDROID_LOG_WARN, "harns-voice",
                            "cohere npu load bucket %s failed (%s); retrying sequentially", b.label.c_str(), e.what());
        unload_bucket(b);
    }
    try {
        if (load_parts(/*sequential=*/true)) {
            b.loaded = true;
            enc.active_bucket = bucket_idx;
            const double lms = elapsed_ms(t_load0);
            if (out_load_ms) *out_load_ms = lms;
            __android_log_print(ANDROID_LOG_INFO, "harns-voice", "cohere npu load: window=%s sequential load_ms=%.1f",
                                b.label.c_str(), lms);
            return true;
        }
    } catch (const Ort::Exception &e) {
        __android_log_print(ANDROID_LOG_WARN, "harns-voice", "cohere npu sequential load bucket %s: %s",
                            b.label.c_str(), e.what());
        unload_bucket(b);
    }
    return false;
}

bool populate_cohere_buckets(CohereNpuEncoder &enc, const std::string &src_root, const std::string &ctx_root) {
    auto make_bucket = [&](const std::string &name, const std::string &label, const std::string &sdir,
                           const std::string &cdir, int t_mel, const std::vector<std::string> &part_paths) {
        CohereBucket b;
        b.name = name;
        b.label = label;
        b.src_dir = sdir;
        b.cache_dir = cdir;
        b.t_mel_bucket = t_mel;
        b.parts.reserve(part_paths.size());
        for (const auto &sp : part_paths) {
            CoherePart cp;
            cp.src_path = sp;
            cp.ctx_path = (fs::path(cdir) / fs::path(sp).filename()).string();
            b.parts.push_back(std::move(cp));
        }
        enc.buckets.push_back(std::move(b));
    };

    std::error_code ec;
    // 1. Primary layout: flat shared-weights bundle (b3 = 30s, b3_part<p>.onnx + part<p>.weights.data).
    for (const auto &[bidx, parts] : discover_shared_buckets(src_root)) {
        const int t_mel = bucket_index_mel_frames(bidx);
        if (t_mel <= 0) continue;
        const std::string bname = "b" + std::to_string(bidx);
        make_bucket(bname, bucket_index_label(bidx), src_root, (fs::path(ctx_root) / bname).string(), t_mel, parts);
    }
    // 2. Fallback: per-bucket subdirectory (30s/).
    if (enc.buckets.empty()) {
        for (const auto &entry : fs::directory_iterator(src_root, ec)) {
            if (!entry.is_directory(ec)) continue;
            const std::string bname = entry.path().filename().string();
            const int t_mel = parse_bucket_mel_frames(bname);
            if (t_mel <= 0) continue;
            auto parts = discover_onnx_parts(entry.path().string());
            if (!parts.empty()) {
                make_bucket(bname, bname, entry.path().string(), (fs::path(ctx_root) / bname).string(), t_mel, parts);
            }
        }
    }
    // 3. Fallback: flat single-bucket encoder directory (part0.onnx .. part{N-1}.onnx).
    if (enc.buckets.empty()) {
        auto parts = discover_onnx_parts(src_root);
        if (!parts.empty()) {
            make_bucket("default", "default", src_root, (fs::path(ctx_root) / "default").string(), 0, parts);
        }
    }
    if (enc.buckets.empty()) {
        __android_log_print(ANDROID_LOG_WARN, "harns-voice", "cohere npu: no ONNX parts in %s", src_root.c_str());
        return false;
    }
    std::sort(enc.buckets.begin(), enc.buckets.end(),
              [](const CohereBucket &a, const CohereBucket &b) { return a.t_mel_bucket < b.t_mel_bucket; });
    return true;
}

Ort::Value make_tensor_from_f32(const Ort::MemoryInfo &mem, const TensorDesc &td,
                                const std::vector<float> &src_f32, std::vector<std::vector<uint16_t>> &f16_pool) {
    if (td.dtype == ONNX_TENSOR_ELEMENT_DATA_TYPE_FLOAT) {
        return Ort::Value::CreateTensor<float>(mem, const_cast<float *>(src_f32.data()), src_f32.size(),
                                               td.shape.data(), td.shape.size());
    }
    if (td.dtype == ONNX_TENSOR_ELEMENT_DATA_TYPE_FLOAT16) {
        f16_pool.emplace_back(src_f32.size());
        auto &dst = f16_pool.back();
        for (size_t i = 0; i < src_f32.size(); ++i) dst[i] = fp32_to_fp16(src_f32[i]);
        return Ort::Value::CreateTensor(mem, dst.data(), dst.size() * sizeof(uint16_t),
                                        td.shape.data(), td.shape.size(), ONNX_TENSOR_ELEMENT_DATA_TYPE_FLOAT16);
    }
    throw std::runtime_error("unsupported input dtype");
}

// Matches transcribe_cohere_v2_npu_encode_fn in include/transcribe/cohere_v2.h.
bool cohere_npu_encode(void *        user,
                       const float * mel,
                       int           n_mels,
                       int           n_mel_frames,
                       int           n_mel_valid,
                       int           sub_kernel,
                       int           sub_stride,
                       int           sub_n_stages,
                       int           dec_d_model,
                       int           T_valid,
                       float *       enc_dec_out) {
    auto *enc = static_cast<CohereNpuEncoder *>(user);
    if (!enc || enc->buckets.empty() || !mel || !enc_dec_out) return false;

    // Always run through the single resident 30s window without swapping or reloading.
    constexpr int chosen = 0;
    CohereBucket &b = enc->buckets[chosen];
    if (n_mel_frames > b.t_mel_bucket) {
        __android_log_print(ANDROID_LOG_WARN, "harns-voice",
                            "cohere npu: mel frames %d exceed 30s window (%d)", n_mel_frames, b.t_mel_bucket);
        return false;
    }
    double load_ms = 0.0;
    if (!b.loaded) {
        if (!ensure_cohere_bucket_loaded(*enc, chosen, &load_ms)) return false;
        enc->dictation_window_loads += 1;
    }
    if (n_mels != b.n_mels || n_mel_frames > b.t_mel_bucket) {
        __android_log_print(ANDROID_LOG_WARN, "harns-voice",
                            "cohere npu: shape mismatch mel=[%d,%d] vs bucket=[%d,%d]",
                            n_mels, n_mel_frames, b.n_mels, b.t_mel_bucket);
        return false;
    }

    const auto t_enc0 = std::chrono::steady_clock::now();
    try {
        std::vector<float> mel_padded(static_cast<size_t>(n_mels) * b.t_mel_bucket, 0.0f);
        for (int m = 0; m < n_mels; ++m) {
            std::memcpy(mel_padded.data() + static_cast<size_t>(m) * b.t_mel_bucket,
                        mel + static_cast<size_t>(m) * n_mel_frames,
                        static_cast<size_t>(n_mel_frames) * sizeof(float));
        }

        std::vector<std::pair<int, int>> stages;
        int tf = b.t_mel_bucket;
        int tv = n_mel_valid;
        for (int s = 0; s < sub_n_stages; ++s) {
            tf = subsample_stage_len(tf, sub_kernel, sub_stride);
            tv = subsample_stage_len(tv, sub_kernel, sub_stride);
            stages.emplace_back(tf, tv);
        }
        const int t_enc_bucket = tf;
        if (tv != T_valid) {
            __android_log_print(ANDROID_LOG_WARN, "harns-voice", "cohere npu: subsample mismatch %d vs %d", tv, T_valid);
            return false;
        }

        std::unordered_map<int, std::vector<float>> sub_mask_by_len;
        for (const auto &st : stages) {
            std::vector<float> v(static_cast<size_t>(st.first), 0.0f);
            for (int t = 0; t < st.second && t < st.first; ++t) v[t] = 1.0f;
            sub_mask_by_len[st.first] = std::move(v);
        }
        std::vector<float> conv_mask(static_cast<size_t>(t_enc_bucket), 0.0f);
        for (int t = 0; t < T_valid && t < t_enc_bucket; ++t) conv_mask[t] = 1.0f;

        std::vector<float> attn_mask_1d(static_cast<size_t>(t_enc_bucket), 0.0f);
        for (int k = T_valid; k < t_enc_bucket; ++k) attn_mask_1d[k] = kCohereAttnMaskNeg;
        std::vector<float> attn_mask_2d;

        Ort::MemoryInfo cpu = Ort::MemoryInfo::CreateCpu(OrtArenaAllocator, OrtMemTypeDefault);

        std::vector<Ort::Value> prev_out;
        for (size_t pi = 0; pi < b.parts.size(); ++pi) {
            CoherePart &part = b.parts[pi];
            std::unique_ptr<Ort::Session> seq_sess;
            Ort::Session *sess = part.session.get();
            if (!sess) {
                seq_sess = load_cohere_part(b, pi, enc->lib_dir);
                sess = seq_sess.get();
            }

            std::vector<const char *> in_names;
            std::vector<Ort::Value> in_vals;
            std::vector<std::vector<uint16_t>> f16_pool;
            in_names.reserve(part.inputs.size());
            in_vals.reserve(part.inputs.size());
            f16_pool.reserve(part.inputs.size());

            for (const TensorDesc &td : part.inputs) {
                in_names.push_back(td.name.c_str());
                const int64_t n = numel(td.shape);
                if (td.kind == InputKind::Mel) {
                    if (n != static_cast<int64_t>(mel_padded.size())) return false;
                    in_vals.push_back(make_tensor_from_f32(cpu, td, mel_padded, f16_pool));
                } else if (td.kind == InputKind::SubMask) {
                    auto it = sub_mask_by_len.find(static_cast<int>(n));
                    if (it == sub_mask_by_len.end()) return false;
                    in_vals.push_back(make_tensor_from_f32(cpu, td, it->second, f16_pool));
                } else if (td.kind == InputKind::ConvMask) {
                    if (n != t_enc_bucket) return false;
                    in_vals.push_back(make_tensor_from_f32(cpu, td, conv_mask, f16_pool));
                } else if (td.kind == InputKind::AttnMask) {
                    if (n == static_cast<int64_t>(attn_mask_1d.size())) {
                        in_vals.push_back(make_tensor_from_f32(cpu, td, attn_mask_1d, f16_pool));
                    } else if (n == static_cast<int64_t>(t_enc_bucket) * t_enc_bucket) {
                        if (attn_mask_2d.empty()) {
                            attn_mask_2d.assign(static_cast<size_t>(t_enc_bucket) * t_enc_bucket, 0.0f);
                            for (int q = 0; q < t_enc_bucket; ++q) {
                                for (int k = T_valid; k < t_enc_bucket; ++k) {
                                    attn_mask_2d[static_cast<size_t>(q) * t_enc_bucket + k] = kCohereAttnMaskNeg;
                                }
                            }
                        }
                        in_vals.push_back(make_tensor_from_f32(cpu, td, attn_mask_2d, f16_pool));
                    } else {
                        return false;
                    }
                } else if (td.kind == InputKind::PrevOut) {
                    if (prev_out.empty()) return false;
                    in_vals.push_back(std::move(prev_out[0]));
                }
            }

            std::vector<const char *> out_names;
            out_names.reserve(part.outputs.size());
            for (const TensorDesc &td : part.outputs) out_names.push_back(td.name.c_str());

            std::vector<Ort::Value> cur_out = sess->Run(Ort::RunOptions{nullptr},
                                                        in_names.data(), in_vals.data(), in_vals.size(),
                                                        out_names.data(), out_names.size());
            if (cur_out.empty()) return false;
            prev_out = std::move(cur_out);
        }

        const Ort::Value &final_v = prev_out[0];
        auto ti = final_v.GetTensorTypeAndShapeInfo();
        const auto oshape = ti.GetShape();
        const auto otype = ti.GetElementType();
        int64_t out_t = 0, out_d = 0;
        if (oshape.size() == 3 && oshape[0] == 1) {
            out_t = oshape[1];
            out_d = oshape[2];
        } else if (oshape.size() == 2) {
            out_t = oshape[0];
            out_d = oshape[1];
        } else {
            return false;
        }
        if (out_d != dec_d_model || out_t < T_valid) return false;

        const size_t copy_count = static_cast<size_t>(T_valid) * static_cast<size_t>(dec_d_model);
        if (otype == ONNX_TENSOR_ELEMENT_DATA_TYPE_FLOAT) {
            std::memcpy(enc_dec_out, final_v.GetTensorData<float>(), copy_count * sizeof(float));
        } else if (otype == ONNX_TENSOR_ELEMENT_DATA_TYPE_FLOAT16) {
            const uint16_t *src = reinterpret_cast<const uint16_t *>(final_v.GetTensorRawData());
            for (size_t i = 0; i < copy_count; ++i) enc_dec_out[i] = fp16_to_fp32(src[i]);
        } else {
            return false;
        }
        const double enc_ms = elapsed_ms(t_enc0);
        enc->dictation_pieces += 1;
        enc->dictation_enc_ms.push_back(enc_ms);
        __android_log_print(ANDROID_LOG_INFO, "harns-voice",
                            "cohere npu encode: piece=%d window=%s mel_frames=%d enc_ms=%.1f load_ms=%.1f window_loads=%d",
                            enc->dictation_pieces, b.label.c_str(), n_mel_frames, enc_ms, load_ms, enc->dictation_window_loads);
        return true;
    } catch (const std::exception &e) {
        __android_log_print(ANDROID_LOG_WARN, "harns-voice", "cohere npu run: %s", e.what());
        return false;
    } catch (...) {
        __android_log_print(ANDROID_LOG_WARN, "harns-voice", "cohere npu run: unknown error");
        return false;
    }
}

}  // namespace

// ─── Whisper JNI entry points ───

extern "C" JNIEXPORT jlong JNICALL
Java_dev_azaeldrm_harns_voice_SpeechNpu_open(JNIEnv *env, jobject, jstring encoder_dir, jstring lib_dir) {
    const std::string model_dir = jstring_to_utf8(env, encoder_dir);
    const std::string native_dir = jstring_to_utf8(env, lib_dir);
    if (model_dir.empty() || native_dir.empty()) return 0;

    // Hexagon FastRPC loads libQnnHtpV75Skel.so from ADSP_LIBRARY_PATH; must be set before the first QNN call.
    setenv("ADSP_LIBRARY_PATH", native_dir.c_str(), 1);

    try {
        Ort::Env &ort_env = shared_env();
        Ort::SessionOptions so;
        std::unordered_map<std::string, std::string> qnn = {
            {"backend_path", native_dir + "/libQnnHtp.so"},
            {"htp_performance_mode", "burst"},
            // ONNX Runtime 1.29.0 was built against QNN 2.42; harns packages QNN 2.52 (Qualcomm made the w8a16 encoder with 2.50).
            {"skip_qnn_version_check", "1"},
        };
        so.AppendExecutionProvider("QNN", qnn);
        auto enc = std::make_unique<NpuEncoder>();
        enc->session = std::make_unique<Ort::Session>(ort_env, (model_dir + "/encoder.onnx").c_str(), so);
        return reinterpret_cast<jlong>(enc.release());
    } catch (const Ort::Exception &e) {
        __android_log_print(ANDROID_LOG_WARN, "harns-voice", "npu open: %s", e.what());
        return 0;
    } catch (...) {
        __android_log_print(ANDROID_LOG_WARN, "harns-voice", "npu open: unknown error");
        return 0;
    }
}

extern "C" JNIEXPORT void JNICALL
Java_dev_azaeldrm_harns_voice_SpeechNpu_close(JNIEnv *, jobject, jlong handle) {
    delete reinterpret_cast<NpuEncoder *>(handle);
}

extern "C" JNIEXPORT jlong JNICALL
Java_dev_azaeldrm_harns_voice_SpeechNpu_encodeFn(JNIEnv *, jobject) {
    return static_cast<jlong>(reinterpret_cast<uintptr_t>(&npu_encode));
}

// ─── Cohere 2B JNI entry points ───

extern "C" JNIEXPORT jboolean JNICALL
Java_dev_azaeldrm_harns_voice_SpeechNpu_cohereCacheReady(JNIEnv *env, jobject, jstring encoder_dir, jstring cache_dir) {
    const std::string src_root = jstring_to_utf8(env, encoder_dir);
    const std::string ctx_root = jstring_to_utf8(env, cache_dir);
    if (src_root.empty() || ctx_root.empty()) return JNI_FALSE;
    CohereNpuEncoder enc;
    if (!populate_cohere_buckets(enc, src_root, ctx_root)) return JNI_FALSE;
    for (const auto &b : enc.buckets) {
        if (!bucket_cache_ready(b)) return JNI_FALSE;
    }
    return JNI_TRUE;
}

extern "C" JNIEXPORT void JNICALL
Java_dev_azaeldrm_harns_voice_SpeechNpu_cancelPrepareCohere(JNIEnv *, jobject) {
    g_cohere_prepare_cancelled.store(true);
}

// Compiles the Cohere 2B 30s window into cache_dir without keeping it loaded in RAM.
// Invokes `callback.onProgress(windowLabel, part, totalParts, doneSteps, totalSteps)` before each part.
extern "C" JNIEXPORT jboolean JNICALL
Java_dev_azaeldrm_harns_voice_SpeechNpu_prepareCohere(JNIEnv *env, jobject, jstring encoder_dir, jstring cache_dir,
                                                      jstring lib_dir, jobject callback) {
    const std::string src_root = jstring_to_utf8(env, encoder_dir);
    const std::string ctx_root = jstring_to_utf8(env, cache_dir);
    const std::string native_dir = jstring_to_utf8(env, lib_dir);
    if (src_root.empty() || ctx_root.empty() || native_dir.empty()) return JNI_FALSE;

    g_cohere_prepare_cancelled.store(false);
    setenv("ADSP_LIBRARY_PATH", native_dir.c_str(), 1);

    try {
        CohereNpuEncoder enc;
        enc.lib_dir = native_dir;
        if (!populate_cohere_buckets(enc, src_root, ctx_root)) return JNI_FALSE;

        PrepareProgress prog;
        if (callback) {
            jclass cls = env->GetObjectClass(callback);
            if (cls) {
                prog.method = env->GetMethodID(cls, "onProgress", "(Ljava/lang/String;IIII)V");
                env->DeleteLocalRef(cls);
            }
            if (prog.method) {
                prog.env = env;
                prog.cb = callback;
            }
        }
        for (const auto &b : enc.buckets) prog.total_steps += static_cast<int>(b.parts.size());

        const auto t_all0 = std::chrono::steady_clock::now();
        for (auto &b : enc.buckets) {
            if (!compile_cohere_bucket(b, enc.lib_dir, &prog)) return JNI_FALSE;
        }
        __android_log_print(ANDROID_LOG_INFO, "harns-voice",
                            "cohere npu prepare: all %zu windows ready total_compile_ms=%.0f",
                            enc.buckets.size(), elapsed_ms(t_all0));
        return JNI_TRUE;
    } catch (const std::exception &e) {
        __android_log_print(ANDROID_LOG_WARN, "harns-voice", "cohere npu prepare: %s", e.what());
        return JNI_FALSE;
    } catch (...) {
        __android_log_print(ANDROID_LOG_WARN, "harns-voice", "cohere npu prepare: unknown error");
        return JNI_FALSE;
    }
}

extern "C" JNIEXPORT jlong JNICALL
Java_dev_azaeldrm_harns_voice_SpeechNpu_openCohere(JNIEnv *env, jobject, jstring encoder_dir, jstring cache_dir,
                                                   jstring lib_dir) {
    const std::string src_root = jstring_to_utf8(env, encoder_dir);
    const std::string ctx_root = jstring_to_utf8(env, cache_dir);
    const std::string native_dir = jstring_to_utf8(env, lib_dir);
    if (src_root.empty() || ctx_root.empty() || native_dir.empty()) return 0;

    setenv("ADSP_LIBRARY_PATH", native_dir.c_str(), 1);

    try {
        auto enc = std::make_unique<CohereNpuEncoder>();
        enc->lib_dir = native_dir;
        if (!populate_cohere_buckets(*enc, src_root, ctx_root)) return 0;

        // First use compiles the 30s window before loading it so libQnnHtpPrepare gets maximum free RAM, then loads the
        // single 30s window once and keeps it permanently resident (matching Whisper on the NPU).
        for (auto &b : enc->buckets) {
            if (!compile_cohere_bucket(b, enc->lib_dir)) return 0;
        }
        if (!ensure_cohere_bucket_loaded(*enc, 0)) return 0;
        return reinterpret_cast<jlong>(enc.release());
    } catch (const std::exception &e) {
        __android_log_print(ANDROID_LOG_WARN, "harns-voice", "cohere npu open: %s", e.what());
        return 0;
    } catch (...) {
        __android_log_print(ANDROID_LOG_WARN, "harns-voice", "cohere npu open: unknown error");
        return 0;
    }
}

extern "C" JNIEXPORT void JNICALL
Java_dev_azaeldrm_harns_voice_SpeechNpu_closeCohere(JNIEnv *, jobject, jlong handle) {
    delete reinterpret_cast<CohereNpuEncoder *>(handle);
}

extern "C" JNIEXPORT jlong JNICALL
Java_dev_azaeldrm_harns_voice_SpeechNpu_cohereEncodeFn(JNIEnv *, jobject) {
    return static_cast<jlong>(reinterpret_cast<uintptr_t>(&cohere_npu_encode));
}

extern "C" JNIEXPORT void JNICALL
Java_dev_azaeldrm_harns_voice_SpeechNpu_cohereBeginDictation(JNIEnv *, jobject, jlong handle) {
    auto *enc = reinterpret_cast<CohereNpuEncoder *>(handle);
    if (!enc) return;
    enc->dictation_pieces = 0;
    enc->dictation_window_loads = 0;
    enc->dictation_enc_ms.clear();
}

extern "C" JNIEXPORT void JNICALL
Java_dev_azaeldrm_harns_voice_SpeechNpu_cohereLogDictation(JNIEnv *, jobject, jlong handle, jint audio_samples,
                                                           jdouble dec_ms, jdouble total_ms) {
    auto *enc = reinterpret_cast<CohereNpuEncoder *>(handle);
    if (!enc) return;
    std::string per_piece = "[";
    for (size_t i = 0; i < enc->dictation_enc_ms.size(); ++i) {
        if (i > 0) per_piece += ", ";
        char buf[32];
        std::snprintf(buf, sizeof(buf), "%.1f", enc->dictation_enc_ms[i]);
        per_piece += buf;
    }
    per_piece += "]";
    const char *reload_note = enc->dictation_window_loads == 0 ? "no reload" : "reloaded";
    __android_log_print(ANDROID_LOG_INFO, "harns-voice",
                        "cohere npu dictation: audio=%.2fs pieces=%d enc_ms=%s dec_ms=%.1f total_ms=%.1f window_loads=%d (%s)",
                        static_cast<double>(audio_samples) / 16000.0, enc->dictation_pieces, per_piece.c_str(),
                        dec_ms, total_ms, enc->dictation_window_loads, reload_note);
}
