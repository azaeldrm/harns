// Runs speech models over a list of clips as harns does (app/modules/harns-voice/android/src/main/cpp/harnsvoice.cpp):
// one model load, timestamps off, greedy, the app's hints in the prompt slot. One JSON line per run.
//   voice-bench --model M --list clips.tsv [--gpu] [--threads N] [--iters N] [--warmup N] [--lang en] [--hints] [--vocab] [--style clean]
//   --hints: the hints as the prompt; --vocab: as separate vocabulary terms (phrase boost, where the engine has it)
//   --npu DIR --npu-lib libQnnHtp.so [--npu-profile PREFIX]: Whisper turbo's encoder on the NPU (android-npu build), needs --lang
// clips.tsv: id <tab> wav path <tab> hints (may be empty)
#include <algorithm>
#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <fstream>
#include <sstream>
#include <string>
#include <vector>

#include "transcribe.h"
#include "wav.h"
#ifdef VOICE_BENCH_NPU
#include "npu_encoder.h"
#endif

static double now() {
    using namespace std::chrono;
    return duration<double, std::milli>(steady_clock::now().time_since_epoch()).count();
}
// kB from /proc/self/status: VmHWM is the peak resident size, VmRSS the current one
static long status_kb(const char *key) {
    std::ifstream in("/proc/self/status");
    for (std::string l; std::getline(in, l);)
        if (l.rfind(key, 0) == 0) return std::atol(l.c_str() + std::strlen(key) + 1);
    return -1;
}
static std::string esc(const char *s) {
    std::string o;
    for (; s && *s; ++s) {
        if (*s == '"' || *s == '\\') { o += '\\'; o += *s; }
        else if (static_cast<unsigned char>(*s) < 0x20) o += ' ';
        else o += *s;
    }
    return o;
}

int main(int argc, char **argv) {
    std::string model, list, lang, style, npu, npu_lib = "libQnnHtp.so", npu_profile;
    int threads = 6, iters = 1, warmup = 0;
    bool gpu = false, hints = false, vocab = false, verbose = false;
    for (int i = 1; i < argc; ++i) {
        const std::string a = argv[i];
        auto val = [&] { if (i + 1 >= argc) { std::fprintf(stderr, "%s needs a value\n", a.c_str()); std::exit(2); } return std::string(argv[++i]); };
        if (a == "--model") model = val(); else if (a == "--list") list = val(); else if (a == "--lang") lang = val();
        else if (a == "--style") style = val(); else if (a == "--threads") threads = std::stoi(val());
        else if (a == "--iters") iters = std::stoi(val()); else if (a == "--warmup") warmup = std::stoi(val());
        else if (a == "--npu") npu = val(); else if (a == "--npu-lib") npu_lib = val(); else if (a == "--npu-profile") npu_profile = val();
        else if (a == "--gpu") gpu = true; else if (a == "--hints") hints = true; else if (a == "--vocab") vocab = true; else if (a == "--verbose") verbose = true;
        else { std::fprintf(stderr, "unknown argument %s\n", a.c_str()); return 2; }
    }
    if (!verbose) transcribe_log_set([](transcribe_log_level, const char *, void *) {}, nullptr);

    transcribe_model_load_params load;
    transcribe_model_load_params_init(&load);
    load.backend = TRANSCRIBE_BACKEND_CPU;
    std::string device = "CPU";
    if (gpu) {
        load.device = nullptr;
        for (int i = 0; i < transcribe_device_count() && !load.device; ++i) {
            transcribe_device_t d = transcribe_device_get(i);
            transcribe_device_info info;
            transcribe_device_info_init(&info);
            if (!d || transcribe_device_get_info(d, &info) != TRANSCRIBE_OK) continue;
            if (info.device_type == TRANSCRIBE_DEVICE_TYPE_GPU || info.device_type == TRANSCRIBE_DEVICE_TYPE_IGPU) {
                load.backend = TRANSCRIBE_BACKEND_AUTO; load.device = d;
                device = info.description ? info.description : info.name;
            }
        }
        if (!load.device) { std::fprintf(stderr, "no GPU device\n"); return 3; }
    }
    transcribe_session_params options;
    transcribe_session_params_init(&options);
    options.n_threads = threads;
    transcribe_session *session = nullptr;
    const double t0 = now();
    const transcribe_status opened = transcribe_open(model.c_str(), &load, &options, &session);
    const double load_ms = now() - t0;
    if (opened != TRANSCRIBE_OK) { std::fprintf(stderr, "open: %s\n", transcribe_status_string(opened)); return 4; }
    double npu_load_ms = 0;
    if (!npu.empty()) {
#ifdef VOICE_BENCH_NPU
        const double n0 = now();
        if (!npu_open(npu, npu_lib, npu_profile)) return 5;
        npu_load_ms = now() - n0;
        device = "NPU encoder, decoder on " + device;
#else
        std::fprintf(stderr, "built without the NPU\n"); return 5;
#endif
    }
    const std::string name = model.substr(model.find_last_of('/') + 1);
    std::printf("{\"event\":\"load\",\"model\":\"%s\",\"device\":\"%s\",\"threads\":%d,\"load_ms\":%.1f,\"npu_load_ms\":%.1f,\"rss_kb\":%ld,\"engine\":\"%d.%d.%d\"}\n",
                name.c_str(), esc(device.c_str()).c_str(), threads, load_ms, npu_load_ms, status_kb("VmRSS:"),
                TRANSCRIBE_VERSION_MAJOR, TRANSCRIBE_VERSION_MINOR, TRANSCRIBE_VERSION_PATCH);
    std::fflush(stdout);

    std::ifstream in(list);
    int bad = 0;
    for (std::string line; std::getline(in, line);) {
        if (line.empty()) continue;
        std::istringstream row(line);
        std::string id, path, hint;
        std::getline(row, id, '\t'); std::getline(row, path, '\t'); std::getline(row, hint, '\t');
        std::vector<float> pcm;
        std::string err;
        if (!transcribe_cli::load_wav_mono_16k(path, pcm, err)) { std::fprintf(stderr, "%s: %s\n", path.c_str(), err.c_str()); ++bad; continue; }
        std::vector<std::string> terms;
        for (size_t at = 0; vocab && at < hint.size();) {
            size_t end = hint.find(", ", at); if (end == std::string::npos) end = hint.size();
            terms.push_back(hint.substr(at, end - at)); at = end + 2;
        }
        std::vector<const char *> term_ptrs;
        for (const std::string &t : terms) term_ptrs.push_back(t.c_str());
        for (int k = -warmup; k < iters; ++k) {
            transcribe_run_params p;
            transcribe_run_params_init(&p);
            p.timestamps = TRANSCRIBE_TIMESTAMPS_NONE;
            if (!lang.empty()) p.language = lang.c_str();
            if (hints && !hint.empty()) p.prompt = hint.c_str();
            if (!term_ptrs.empty()) { p.vocabulary = term_ptrs.data(); p.n_vocabulary = static_cast<int32_t>(term_ptrs.size()); }
#if TRANSCRIBE_VERSION_MINOR >= 6
            if (style == "clean") p.transcript_style = TRANSCRIBE_TRANSCRIPT_STYLE_CLEAN;
#endif
            const double t = now();
            const transcribe_status st = transcribe_run(session, pcm.data(), static_cast<int>(pcm.size()), &p);
            const double ms = now() - t;
            if (st != TRANSCRIBE_OK) ++bad;
            transcribe_timings tm;
            transcribe_timings_init(&tm);
            transcribe_get_timings(session, &tm);
            double npu_run = 0, npu_convert = 0;
#ifdef VOICE_BENCH_NPU
            if (!npu.empty()) { npu_run = npu_times().run_ms; npu_convert = npu_times().convert_ms; }
#endif
            std::printf("{\"event\":\"run\",\"model\":\"%s\",\"id\":\"%s\",\"iter\":%d,\"audio_s\":%.3f,\"wall_ms\":%.1f,\"mel_ms\":%.1f,"
                        "\"encode_ms\":%.1f,\"decode_ms\":%.1f,\"npu_run_ms\":%.1f,\"npu_convert_ms\":%.1f,\"status\":\"%s\",\"peak_kb\":%ld,\"text\":\"%s\"}\n",
                        name.c_str(), id.c_str(), k, pcm.size() / 16000.0, ms, tm.mel_ms, tm.encode_ms, tm.decode_ms, npu_run, npu_convert,
                        transcribe_status_string(st), status_kb("VmHWM:"), esc(transcribe_full_text(session)).c_str());
            std::fflush(stdout);
        }
    }
    transcribe_close(session);
#ifdef VOICE_BENCH_NPU
    if (!npu.empty()) npu_close();
#endif
    return bad ? 1 : 0;
}
