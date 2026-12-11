// Whisper large-v3-turbo's encoder on the phone's NPU: Qualcomm's precompiled w8a16 encoder through ONNX Runtime's
// QNN provider (libharnsvoice_npu.so, arm64 only). Built as its own library so plain Whisper never loads
// libonnxruntime.so. Its one real node is a QNN context binary, so it either runs on the Hexagon HTP or fails.
#include <android/log.h>
#include <jni.h>

#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstdlib>
#include <cstring>
#include <memory>
#include <mutex>
#include <string>
#include <unordered_map>
#include <vector>

#include "onnxruntime_cxx_api.h"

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

uint16_t fp32_to_fp16(float x) {
    __fp16 h = static_cast<__fp16>(x);
    uint16_t bits;
    std::memcpy(&bits, &h, sizeof(bits));
    return bits;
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

std::string jstring_to_utf8(JNIEnv *env, jstring s) {
    if (!s) return {};
    const char *chars = env->GetStringUTFChars(s, nullptr);
    if (!chars) return {};
    std::string out(chars);
    env->ReleaseStringUTFChars(s, chars);
    return out;
}

}  // namespace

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
