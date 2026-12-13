#include <android/log.h>
#include <jni.h>

#include <algorithm>
#include <atomic>
#include <chrono>
#include <mutex>
#include <string>
#include <vector>

#include "jni-class.h"
#include "transcribe.h"
#include "transcribe/cohere_v2.h"
#include "transcribe/whisper.h"

// A speech model through transcribe.cpp, from the file ModelStore
// verified. Adapted from Hex's hexenglish.cpp (github.com/anomalyco/hex, MIT): one session kept open, a job number per
// transcription so cancel() stops only the one it meant, and no spoken words logged (transcribe.cpp's log names words
// it heard; only statuses and timings are logged).
struct HarnsHandle {
    transcribe_model *model = nullptr;
    transcribe_session *session = nullptr;
    bool use_vocab = false;
    bool is_cohere_npu = false;
};

static double elapsed_ms(std::chrono::steady_clock::time_point start) {
    using namespace std::chrono;
    return duration<double, std::milli>(steady_clock::now() - start).count();
}

// The transcription cancel() asked to stop, by Engine.kt's job number. transcribe.cpp asks before each decode step.
static std::atomic<jlong> abandoned{0};
// Why the last load failed (transcribe_status), so the app can tell running out of memory from an unusable file.
static std::atomic<int> failure{TRANSCRIBE_OK};
// How the last transcription ended (transcribe_status), for the error line when it gave no text. Only the status is
// logged, never words.
static std::atomic<int> lastRun{TRANSCRIBE_OK};
// Per-piece timings from the last transcription (microseconds), exposed for harns-voice piece and NPU summary logging.
static std::atomic<int64_t> lastEncUs{0};
static std::atomic<int64_t> lastDecUs{0};
static std::atomic<int64_t> lastTotalUs{0};
// Detected language code from the last transcription (e.g. "en" for Whisper; empty when the model does not report one).
static std::mutex lastLangMu;
static std::string lastLang;

static jlong open_session(JNIEnv *env, jstring file, jint threads, bool skip_encoder,
                          transcribe_whisper_npu_encode_fn whisper_npu_fn,
                          transcribe_cohere_v2_npu_encode_fn cohere_npu_fn,
                          void *npu_user) {
    static const bool quiet = [] { transcribe_log_set([](transcribe_log_level, const char *, void *) {}, nullptr); return true; }();
    (void) quiet;
    const auto t0 = std::chrono::steady_clock::now();
    const char *path = env->GetStringUTFChars(file, nullptr);
    if (!path) { failure.store(TRANSCRIBE_ERR_OOM); return 0; }
    transcribe_model_load_params load;
    transcribe_model_load_params_init(&load);
    load.backend = TRANSCRIBE_BACKEND_CPU;
    load.skip_encoder = skip_encoder;
#ifdef HARNS_GPU
    // libharnsvoice_opencl.so: the model on the first GPU device (the Adreno, through ggml's OpenCL backend); with a
    // device handle, AUTO means exactly that device. No GPU device: this load fails and Engine.kt uses the CPU library.
    load.device = nullptr;
    for (int i = 0; i < transcribe_device_count(); ++i) {
        transcribe_device_t device = transcribe_device_get(i);
        transcribe_device_info info;
        transcribe_device_info_init(&info);
        if (!device || transcribe_device_get_info(device, &info) != TRANSCRIBE_OK) continue;
        if (info.device_type == TRANSCRIBE_DEVICE_TYPE_GPU || info.device_type == TRANSCRIBE_DEVICE_TYPE_IGPU) {
            load.backend = TRANSCRIBE_BACKEND_AUTO;
            load.device = device;
            break;
        }
    }
    if (!load.device) { env->ReleaseStringUTFChars(file, path); failure.store(TRANSCRIBE_ERR_BACKEND); return 0; }
#endif
    transcribe_session_params options;
    transcribe_session_params_init(&options);
    options.n_threads = std::clamp<int>(threads, 1, 8);
    transcribe_model *model = nullptr;
    transcribe_session *session = nullptr;
    transcribe_status status = transcribe_model_load_file(path, &load, &model);
    env->ReleaseStringUTFChars(file, path);
    bool use_vocab = false;
    if (status == TRANSCRIBE_OK) {
        use_vocab = transcribe_model_supports(model, TRANSCRIBE_FEATURE_VOCABULARY);
        status = transcribe_session_init(model, &options, &session);
    }
    if (status == TRANSCRIBE_OK && whisper_npu_fn != nullptr) {
        status = transcribe_whisper_set_npu_encoder(session, whisper_npu_fn, npu_user);
    } else if (status == TRANSCRIBE_OK && cohere_npu_fn != nullptr) {
        status = transcribe_cohere_v2_set_npu_encoder(session, cohere_npu_fn, npu_user);
    }
    if (status != TRANSCRIBE_OK) {
        if (session) transcribe_session_free(session);
        if (model) transcribe_model_free(model);
        failure.store(status);
        __android_log_print(ANDROID_LOG_WARN, "harns-voice", "transcribe_open: %s (%d)", transcribe_status_string(status), static_cast<int>(status));
        return 0;
    }
    failure.store(TRANSCRIBE_OK);
    __android_log_print(ANDROID_LOG_INFO, "harns-voice", "decoder load: load_ms=%.1f skip_encoder=%d vocab=%d",
                        elapsed_ms(t0), skip_encoder ? 1 : 0, use_vocab ? 1 : 0);
    return reinterpret_cast<jlong>(new HarnsHandle{model, session, use_vocab, cohere_npu_fn != nullptr});
}

extern "C" JNIEXPORT jlong JNICALL
JNI(nativeLoad)(JNIEnv *env, jobject, jstring file, jint threads) {
    return open_session(env, file, threads, /*skip_encoder=*/false, nullptr, nullptr, nullptr);
}

#ifdef HARNS_GPU
// Whisper decoder on the GPU (encoder weights skipped) paired with an external NPU encoder callback from libharnsvoice_npu.so.
extern "C" JNIEXPORT jlong JNICALL
JNI(loadWithNpu)(JNIEnv *env, jobject, jstring file, jint threads, jlong encode_fn, jlong npu_handle) {
    auto fn = reinterpret_cast<transcribe_whisper_npu_encode_fn>(static_cast<uintptr_t>(encode_fn));
    void *user = reinterpret_cast<void *>(static_cast<uintptr_t>(npu_handle));
    if (!fn || !user) { failure.store(TRANSCRIBE_ERR_INVALID_ARG); return 0; }
    return open_session(env, file, threads, /*skip_encoder=*/true, fn, nullptr, user);
}
#else
// Cohere 2B decoder on the CPU (encoder + timestamp weights skipped) paired with an external NPU encoder callback from libharnsvoice_npu.so.
extern "C" JNIEXPORT jlong JNICALL
JNI(loadWithCohereNpu)(JNIEnv *env, jobject, jstring file, jint threads, jlong encode_fn, jlong npu_handle) {
    auto fn = reinterpret_cast<transcribe_cohere_v2_npu_encode_fn>(static_cast<uintptr_t>(encode_fn));
    void *user = reinterpret_cast<void *>(static_cast<uintptr_t>(npu_handle));
    if (!fn || !user) { failure.store(TRANSCRIBE_ERR_INVALID_ARG); return 0; }
    return open_session(env, file, threads, /*skip_encoder=*/true, nullptr, fn, user);
}
#endif

extern "C" JNIEXPORT jboolean JNICALL
JNI(nativeOutOfMemory)(JNIEnv *, jobject) { return failure.load() == TRANSCRIBE_ERR_OOM; }

extern "C" JNIEXPORT void JNICALL
JNI(nativeFree)(JNIEnv *, jobject, jlong handle) {
    auto *h = reinterpret_cast<HarnsHandle *>(handle);
    if (!h) return;
    if (h->session) transcribe_session_free(h->session);
    if (h->model) transcribe_model_free(h->model);
    delete h;
}

extern "C" JNIEXPORT void JNICALL
JNI(abort)(JNIEnv *, jobject, jlong job) { abandoned.store(job); }

static std::vector<std::string> split_hints(const std::string &hints) {
    std::vector<std::string> terms;
    for (size_t at = 0; at < hints.size();) {
        size_t end = hints.find(", ", at);
        if (end == std::string::npos) end = hints.size();
        if (end > at) terms.push_back(hints.substr(at, end - at));
        at = end + 2;
    }
    return terms;
}

static transcribe_status run(const HarnsHandle *h, const std::vector<float> &pcm, const std::string &hints,
                             const std::string &language, size_t &hint_count) {
    transcribe_run_params params;
    transcribe_run_params_init(&params);
    params.timestamps = TRANSCRIBE_TIMESTAMPS_NONE;
    params.language = !language.empty() ? language.c_str() : nullptr;
    std::vector<std::string> terms;
    std::vector<const char *> term_ptrs;
    if (h->use_vocab) {
        // Cohere Transcribe 2: vocabulary terms go to the decoder phrase boost (no context-text prompt).
        terms = split_hints(hints);
        term_ptrs.reserve(terms.size());
        for (const std::string &t : terms) term_ptrs.push_back(t.c_str());
        if (!term_ptrs.empty()) {
            params.vocabulary = term_ptrs.data();
            params.n_vocabulary = static_cast<int32_t>(term_ptrs.size());
        }
        hint_count = term_ptrs.size();
    } else {
        // Whisper's context slot (Session passes no hints to a model without one): names and words the person is likely to
        // say (services/voice.ts's hints). Over the budget transcribe.cpp keeps its end, so the hints put what matters most last.
        params.prompt = !hints.empty() ? hints.c_str() : nullptr;
        hint_count = hints.size();
    }
    return transcribe_run(h->session, pcm.data(), static_cast<int>(pcm.size()), &params);
}

// UTF-8 text, or null when it failed or abort() stopped it.
extern "C" JNIEXPORT jbyteArray JNICALL
JNI(nativeTranscribe)(JNIEnv *env, jobject, jlong handle, jfloatArray samples, jint count,
                      jstring hints, jstring language, jlong job) {
    auto *h = reinterpret_cast<HarnsHandle *>(handle);
    if (!h || !h->session || count < 1 || count > env->GetArrayLength(samples)) return nullptr;
    std::vector<float> pcm(count);
    env->GetFloatArrayRegion(samples, 0, count, pcm.data());
    if (env->ExceptionCheck()) return nullptr;
    std::string hint_str;
    if (hints) {
        const char *chars = env->GetStringUTFChars(hints, nullptr);
        if (chars) { hint_str = chars; env->ReleaseStringUTFChars(hints, chars); }
    }
    std::string lang;
    if (language) {
        const char *chars = env->GetStringUTFChars(language, nullptr);
        if (chars) { lang = chars; env->ReleaseStringUTFChars(language, chars); }
    }
    const auto t0 = std::chrono::steady_clock::now();
    size_t hint_count = 0;
    transcribe_set_abort_callback(h->session, [](void *mine) { return abandoned.load() == *static_cast<const jlong *>(mine); }, &job);
    transcribe_status status = run(h, pcm, hint_str, lang, hint_count);
    // A prompt it refuses (a control-token literal slipped through) shouldn't cost the words: once more without it.
    if (status == TRANSCRIBE_ERR_INVALID_ARG && !hint_str.empty()) {
        hint_str.clear();
        status = run(h, pcm, hint_str, lang, hint_count);
    }
    // An unsupported carried language code shouldn't cost the words either: fall back to autodetect.
    if (status == TRANSCRIBE_ERR_UNSUPPORTED_LANGUAGE && !lang.empty()) {
        lang.clear();
        status = run(h, pcm, hint_str, lang, hint_count);
    }
    transcribe_set_abort_callback(h->session, nullptr, nullptr);
    const double total_ms = elapsed_ms(t0);
    lastRun.store(status);
    transcribe_timings tm;
    transcribe_timings_init(&tm);
    transcribe_get_timings(h->session, &tm);
    lastEncUs.store(static_cast<int64_t>(tm.encode_ms * 1000.0));
    lastDecUs.store(static_cast<int64_t>(tm.decode_ms * 1000.0));
    lastTotalUs.store(static_cast<int64_t>(total_ms * 1000.0));
    {
        const char *dl = transcribe_detected_language(h->session);
        std::lock_guard<std::mutex> lk(lastLangMu);
        lastLang = (dl && dl[0]) ? dl : "";
    }
    if (status != TRANSCRIBE_OK) {
        __android_log_print(ANDROID_LOG_WARN, "harns-voice", "transcribe_run: %s (%d), %d samples, hints %zu",
                            transcribe_status_string(status), static_cast<int>(status), static_cast<int>(count), hint_count);
    } else {
        __android_log_print(ANDROID_LOG_INFO, "harns-voice",
                            "transcribe: audio=%.2fs mel_ms=%.1f enc_ms=%.1f dec_ms=%.1f total_ms=%.1f %s=%zu",
                            static_cast<double>(count) / 16000.0, tm.mel_ms, tm.encode_ms, tm.decode_ms, total_ms,
                            h->use_vocab ? "vocab_terms" : "prompt_bytes", hint_count);
    }
    // A decode cut at its token budget or stopped repeating itself still holds what it heard.
    if (status != TRANSCRIBE_OK && status != TRANSCRIBE_ERR_OUTPUT_TRUNCATED && status != TRANSCRIBE_ERR_OUTPUT_REPETITION)
        return nullptr;
    const char *text = transcribe_full_text(h->session);
    if (!text) { __android_log_print(ANDROID_LOG_WARN, "harns-voice", "transcribe_run: no text"); return nullptr; }
    std::string bytes(text);
    // JNI's modified UTF-8 is not standard UTF-8 (notably for supplementary code points).
    auto result = env->NewByteArray(static_cast<jsize>(bytes.size()));
    if (result) env->SetByteArrayRegion(result, 0, static_cast<jsize>(bytes.size()), reinterpret_cast<const jbyte *>(bytes.data()));
    return result;
}

// The last transcription's status, by name ("ok", "out of memory", …), for the error line.
extern "C" JNIEXPORT jstring JNICALL
JNI(lastStatus)(JNIEnv *env, jobject) {
    return env->NewStringUTF(transcribe_status_string(static_cast<transcribe_status>(lastRun.load())));
}

extern "C" JNIEXPORT jstring JNICALL
JNI(nativeLastDetectedLanguage)(JNIEnv *env, jobject) {
    std::string copy;
    {
        std::lock_guard<std::mutex> lk(lastLangMu);
        copy = lastLang;
    }
    return copy.empty() ? nullptr : env->NewStringUTF(copy.c_str());
}

extern "C" JNIEXPORT jdouble JNICALL
JNI(nativeLastEncMs)(JNIEnv *, jobject) {
    return static_cast<jdouble>(lastEncUs.load()) / 1000.0;
}

extern "C" JNIEXPORT jdouble JNICALL
JNI(nativeLastDecMs)(JNIEnv *, jobject) {
    return static_cast<jdouble>(lastDecUs.load()) / 1000.0;
}

extern "C" JNIEXPORT jdouble JNICALL
JNI(nativeLastTotalMs)(JNIEnv *, jobject) {
    return static_cast<jdouble>(lastTotalUs.load()) / 1000.0;
}
