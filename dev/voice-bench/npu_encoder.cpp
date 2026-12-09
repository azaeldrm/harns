// Whisper turbo's encoder on the phone's NPU: Qualcomm's ready-made w8a16 encoder through ONNX Runtime's QNN provider.
// Its one real node is a QNN context, which no other provider can run: it runs on the NPU or fails.
#include "npu_encoder.h"

#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstdio>
#include <memory>
#include <unordered_map>
#include <vector>

#include "ggml.h"
#include "onnxruntime_cxx_api.h"

extern "C" bool (*voice_bench_npu_encode)(const float *, int, int, int, int, uint16_t *, uint16_t *);

namespace {
constexpr int kMels = 128, kFrames = 3000, kLayers = 4, kHeads = 20, kDim = 64, kT = 1500;
// scale and zero point from the model's metadata.json (v0.68.0)
constexpr float kInScale = 0.00004746108970721252f;
constexpr int kInZero = 31605, kOutZero = 128;
constexpr float kScaleK[kLayers] = {0.12609827518463135f, 0.07086604833602905f, 0.06425176560878754f, 0.04914793744683266f};
constexpr float kScaleV[kLayers] = {0.022534141317009926f, 0.01209748163819313f, 0.015134074725210667f, 0.029431624338030815f};

std::unique_ptr<Ort::Env> env;
std::unique_ptr<Ort::Session> session;
NpuTimes times;

double now() {
    using namespace std::chrono;
    return duration<double, std::milli>(steady_clock::now().time_since_epoch()).count();
}

bool encode(const float *mel, int n_mels, int n_frames, int d_model, int n_layer, uint16_t *k, uint16_t *v) {
    if (n_mels != kMels || n_frames != kFrames || d_model != kHeads * kDim || n_layer != kLayers) {
        std::fprintf(stderr, "npu: the model isn't whisper-large-v3-turbo\n");
        return false;
    }
    try {
        const double t0 = now();
        static std::vector<uint16_t> in(kMels * kFrames);  // ours has the mel bins innermost, theirs the frames
        for (int t = 0; t < kFrames; ++t)
            for (int m = 0; m < kMels; ++m)
                in[m * kFrames + t] = static_cast<uint16_t>(std::clamp(std::lround(mel[t * kMels + m] / kInScale) + kInZero, 0L, 65535L));
        const int64_t shape[] = {1, kMels, kFrames};
        Ort::MemoryInfo cpu = Ort::MemoryInfo::CreateCpu(OrtArenaAllocator, OrtMemTypeDefault);
        Ort::Value input = Ort::Value::CreateTensor<uint16_t>(cpu, in.data(), in.size(), shape, 3);
        const char *in_name = "input_features";
        const char *out_names[] = {"k_cache_cross_0", "v_cache_cross_0", "k_cache_cross_1", "v_cache_cross_1",
                                   "k_cache_cross_2", "v_cache_cross_2", "k_cache_cross_3", "v_cache_cross_3"};
        const double t1 = now();
        std::vector<Ort::Value> out = session->Run(Ort::RunOptions{nullptr}, &in_name, &input, 1, out_names, 2 * kLayers);
        const double t2 = now();
        for (int il = 0; il < kLayers; ++il) {
            uint16_t lk[256], lv[256];
            for (int q = 0; q < 256; ++q) {
                lk[q] = ggml_fp32_to_fp16((q - kOutZero) * kScaleK[il]);
                lv[q] = ggml_fp32_to_fp16((q - kOutZero) * kScaleV[il]);
            }
            const uint8_t *qk = out[2 * il].GetTensorData<uint8_t>();      // [head, 1, dim, time]
            const uint8_t *qv = out[2 * il + 1].GetTensorData<uint8_t>();  // [head, 1, time, dim]
            uint16_t *dk = k + static_cast<size_t>(il) * kT * d_model, *dv = v + static_cast<size_t>(il) * kT * d_model;
            for (int h = 0; h < kHeads; ++h)
                for (int t = 0; t < kT; ++t)
                    for (int d = 0; d < kDim; ++d) {
                        dk[t * d_model + h * kDim + d] = lk[qk[(h * kDim + d) * kT + t]];
                        dv[t * d_model + h * kDim + d] = lv[qv[(h * kT + t) * kDim + d]];
                    }
        }
        times = {t2 - t1, (t1 - t0) + (now() - t2)};
        return true;
    } catch (const Ort::Exception &e) {
        std::fprintf(stderr, "npu run: %s\n", e.what());
        return false;
    }
}
}  // namespace

bool npu_open(const std::string &model_dir, const std::string &backend, const std::string &profile) {
    try {
        env = std::make_unique<Ort::Env>(ORT_LOGGING_LEVEL_WARNING, "voice-bench");
        env->DisableTelemetryEvents();
        Ort::SessionOptions so;
        if (!profile.empty()) so.EnableProfiling(profile.c_str());  // names the provider that ran each node
        std::unordered_map<std::string, std::string> qnn = {
            {"backend_path", backend}, {"htp_performance_mode", "burst"},
            {"skip_qnn_version_check", "1"}};  // the model was made with QNN 2.50, this ONNX Runtime with 2.42
        so.AppendExecutionProvider("QNN", qnn);
        session = std::make_unique<Ort::Session>(*env, (model_dir + "/encoder.onnx").c_str(), so);
    } catch (const Ort::Exception &e) {
        std::fprintf(stderr, "npu open: %s\n", e.what());
        return false;
    }
    voice_bench_npu_encode = encode;
    return true;
}
NpuTimes npu_times() { return times; }
void npu_close() { voice_bench_npu_encode = nullptr; session.reset(); env.reset(); }
