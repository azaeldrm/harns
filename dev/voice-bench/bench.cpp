// Runs speech models over a list of clips as harns does (app/modules/harns-voice/android/src/main/cpp/harnsvoice.cpp):
// one model load, timestamps off, greedy, the app's hints in the prompt slot. One JSON line per run.
//   voice-bench --model M --list clips.tsv [--gpu] [--enc SPEC] [--dec SPEC] [--list-devices] [--threads N] [--iters N] [--warmup N] [--lang en] [--hints] [--vocab] [--style clean]
//   --enc/--dec SPEC: cpu | gpu | opencl | <device name/substring> (--dec sets TRANSCRIBE_DECODER_DEVICE, needs decoder-device.patch)
//   --hints: the hints as the prompt; --vocab: as separate vocabulary terms (phrase boost, where the engine has it)
//   --npu DIR --npu-lib libQnnHtp.so [--npu-profile PREFIX]: Whisper turbo's encoder on the NPU (android-npu build), needs --lang
// clips.tsv: id <tab> wav path <tab> hints (may be empty)
#include <algorithm>
#include <cctype>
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

static std::string lower_ascii(const char *s) {
    std::string o;
    for (; s && *s; ++s) o += static_cast<char>(std::tolower(static_cast<unsigned char>(*s)));
    return o;
}

static bool find_device(const std::string &spec, transcribe_device_t &out_dev, std::string &out_desc, bool &out_is_cpu) {
    const std::string want = lower_ascii(spec.c_str());
    const int n = transcribe_device_count();
    auto pick = [&](int i) {
        transcribe_device_t d = transcribe_device_get(i);
        transcribe_device_info info;
        transcribe_device_info_init(&info);
        if (!d || transcribe_device_get_info(d, &info) != TRANSCRIBE_OK) return false;
        out_dev = d;
        out_is_cpu = (info.device_type == TRANSCRIBE_DEVICE_TYPE_CPU);
        const std::string nm = info.name ? info.name : "";
        const std::string ds = info.description ? info.description : nm;
        out_desc = (!nm.empty() && ds != nm) ? (ds + " (" + nm + ")") : ds;
        return true;
    };
    if (want == "cpu") {
        for (int i = 0; i < n; ++i) {
            transcribe_device_t d = transcribe_device_get(i);
            transcribe_device_info info; transcribe_device_info_init(&info);
            if (d && transcribe_device_get_info(d, &info) == TRANSCRIBE_OK && info.device_type == TRANSCRIBE_DEVICE_TYPE_CPU)
                return pick(i);
        }
        return false;
    }
    if (want == "gpu" || want == "opencl") {
        for (int pass = 0; pass < 2; ++pass) {
            for (int i = 0; i < n; ++i) {
                transcribe_device_t d = transcribe_device_get(i);
                transcribe_device_info info; transcribe_device_info_init(&info);
                if (!d || transcribe_device_get_info(d, &info) != TRANSCRIBE_OK) continue;
                if (info.device_type != TRANSCRIBE_DEVICE_TYPE_GPU && info.device_type != TRANSCRIBE_DEVICE_TYPE_IGPU) continue;
                const std::string nm = lower_ascii(info.name);
                if (pass == 0 && nm.find("opencl") != std::string::npos) return pick(i);
                if (pass == 1) return pick(i);
            }
        }
        return false;
    }
    for (int pass = 0; pass < 2; ++pass) {
        for (int i = 0; i < n; ++i) {
            transcribe_device_t d = transcribe_device_get(i);
            transcribe_device_info info; transcribe_device_info_init(&info);
            if (!d || transcribe_device_get_info(d, &info) != TRANSCRIBE_OK) continue;
            const std::string nm = lower_ascii(info.name), ds = lower_ascii(info.description);
            if ((pass == 0 && nm == want) || (pass == 1 && (nm.find(want) != std::string::npos || ds.find(want) != std::string::npos)))
                return pick(i);
        }
    }
    return false;
}

int main(int argc, char **argv) {
    std::string model, list, lang, style, npu, npu_lib = "libQnnHtp.so", npu_profile, enc_dev, dec_dev;
    int threads = 6, iters = 1, warmup = 0;
    bool gpu = false, hints = false, vocab = false, verbose = false, list_devices = false;
    for (int i = 1; i < argc; ++i) {
        const std::string a = argv[i];
        auto val = [&] { if (i + 1 >= argc) { std::fprintf(stderr, "%s needs a value\n", a.c_str()); std::exit(2); } return std::string(argv[++i]); };
        if (a == "--model") model = val(); else if (a == "--list") list = val(); else if (a == "--lang") lang = val();
        else if (a == "--style") style = val(); else if (a == "--threads") threads = std::stoi(val());
        else if (a == "--iters") iters = std::stoi(val()); else if (a == "--warmup") warmup = std::stoi(val());
        else if (a == "--npu") npu = val(); else if (a == "--npu-lib") npu_lib = val(); else if (a == "--npu-profile") npu_profile = val();
        else if (a == "--enc") enc_dev = val(); else if (a == "--dec") dec_dev = val();
        else if (a == "--list-devices") list_devices = true;
        else if (a == "--gpu") gpu = true; else if (a == "--hints") hints = true; else if (a == "--vocab") vocab = true; else if (a == "--verbose") verbose = true;
        else { std::fprintf(stderr, "unknown argument %s\n", a.c_str()); return 2; }
    }
    if (!verbose) transcribe_log_set([](transcribe_log_level, const char *, void *) {}, nullptr);

    if (list_devices) {
        const int n = transcribe_device_count();
        for (int i = 0; i < n; ++i) {
            transcribe_device_t d = transcribe_device_get(i);
            transcribe_device_info info; transcribe_device_info_init(&info);
            if (!d || transcribe_device_get_info(d, &info) != TRANSCRIBE_OK) continue;
            std::printf("%d\ttype=%d\tname=%s\tdesc=%s\n", i, static_cast<int>(info.device_type),
                        info.name ? info.name : "", info.description ? info.description : "");
        }
        return 0;
    }

    transcribe_model_load_params load;
    transcribe_model_load_params_init(&load);
    load.backend = TRANSCRIBE_BACKEND_CPU;
    std::string device = "CPU";
    if (!enc_dev.empty() || gpu) {
        const std::string spec = !enc_dev.empty() ? enc_dev : "gpu";
        bool is_cpu = false;
        if (!find_device(spec, load.device, device, is_cpu)) {
            std::fprintf(stderr, "no device matching '%s'\n", spec.c_str()); return 3;
        }
        load.backend = is_cpu ? TRANSCRIBE_BACKEND_CPU : TRANSCRIBE_BACKEND_AUTO;
    }
    if (!dec_dev.empty()) {
        setenv("TRANSCRIBE_DECODER_DEVICE", dec_dev.c_str(), 1);
    }
    const char *dec_env = std::getenv("TRANSCRIBE_DECODER_DEVICE");
    if (dec_env && dec_env[0]) {
        transcribe_device_t dd = nullptr; std::string ddesc; bool dcpu = false;
        if (find_device(dec_env, dd, ddesc, dcpu)) device = device + " enc, " + ddesc + " dec";
        else device = device + " enc, " + std::string(dec_env) + " dec";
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
