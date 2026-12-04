// BENCHMARK (Settings › Voice input › Voice benchmark): the extra JNI entry points the benchmark needs, in every engine
// library. Dictation never calls them. Once a configuration wins, this file goes (or what it learned moves into
// harnsvoice.cpp's load).
//
// benchLoad opens a session like harnsvoice.cpp's load, optionally on the library's GPU device, and keeps why it failed;
// benchDevice says where the model landed; benchTimings gives the last run's encoder and decoder time; benchSplits says
// how the scheduler split the last graphs between backends (ggml's GGML_SCHED_DEBUG split lines, counted, never kept),
// which shows ops that fell back to the CPU. Nothing here logs; the log lines it reads at load name devices and
// statuses, not words, and words heard are never read (the counting callback keeps only split headers).
#include <jni.h>

#include <algorithm>
#include <cstdlib>
#include <cstring>
#include <map>
#include <mutex>
#include <string>

#include "jni-class.h"
#include "transcribe.h"

namespace {

std::mutex lock;
std::string reason;                // why the last benchLoad failed
std::string loadNote;              // the last warning or error logged while loading
bool loading = false;
std::map<std::string, int> splits; // backend name → split count since the last benchSplits

void listen(transcribe_log_level level, const char *text, void *) {
    if (!text) return;
    std::lock_guard<std::mutex> hold(lock);
    if (const char *at = std::strstr(text, "## SPLIT #")) {
        // "## SPLIT #3: Vulkan0 # 2 inputs"
        const char *name = std::strchr(at, ':');
        if (!name) return;
        name += 2;
        const char *end = std::strstr(name, " # ");
        splits[std::string(name, end ? static_cast<size_t>(end - name) : std::strlen(name))]++;
        return;
    }
    if (loading && (level == TRANSCRIBE_LOG_LEVEL_WARN || level == TRANSCRIBE_LOG_LEVEL_ERROR)) loadNote.assign(text, std::min<size_t>(std::strlen(text), 200));
}

jstring utf(JNIEnv *env, const std::string &s) { return env->NewStringUTF(s.c_str()); }

} // namespace

// A session for `file` with `threads` CPU threads, on the library's first GPU device when `gpu` (else the CPU), or 0
// (benchReason says why).
extern "C" JNIEXPORT jlong JNICALL
JNI(benchLoad)(JNIEnv *env, jobject, jstring file, jint threads, jboolean gpu) {
    {
        std::lock_guard<std::mutex> hold(lock);
        reason.clear(); loadNote.clear(); splits.clear(); loading = true;
    }
    transcribe_log_set(listen, nullptr);
    transcribe_model_load_params load;
    transcribe_model_load_params_init(&load);
    load.backend = TRANSCRIBE_BACKEND_CPU;
    if (gpu) {
        // count the scheduler's splits (read when each session's scheduler is made); benchSplits turns it off again
        setenv("GGML_SCHED_DEBUG", "1", 1);
        std::string seen;
        for (int i = 0; i < transcribe_device_count(); ++i) {
            transcribe_device_t device = transcribe_device_get(i);
            transcribe_device_info info;
            transcribe_device_info_init(&info);
            if (!device || transcribe_device_get_info(device, &info) != TRANSCRIBE_OK) continue;
            if (info.device_type == TRANSCRIBE_DEVICE_TYPE_GPU || info.device_type == TRANSCRIBE_DEVICE_TYPE_IGPU) {
                load.backend = TRANSCRIBE_BACKEND_AUTO; // with a device handle, AUTO means exactly that device
                load.device = device;
                break;
            }
            seen += (seen.empty() ? "" : ", ") + std::string(info.name ? info.name : "?");
        }
        if (!load.device) {
            std::lock_guard<std::mutex> hold(lock);
            reason = "no GPU device (found: " + (seen.empty() ? std::string("none") : seen) + ")";
            loading = false;
            return 0;
        }
    }
    transcribe_session_params options;
    transcribe_session_params_init(&options);
    options.n_threads = std::clamp<int>(threads, 1, 8);
    const char *path = env->GetStringUTFChars(file, nullptr);
    if (!path) return 0;
    transcribe_session *session = nullptr;
    const transcribe_status status = transcribe_open(path, &load, &options, &session);
    env->ReleaseStringUTFChars(file, path);
    std::lock_guard<std::mutex> hold(lock);
    loading = false;
    if (status != TRANSCRIBE_OK) {
        reason = transcribe_status_string(status);
        if (!loadNote.empty()) reason += ": " + loadNote;
        return 0;
    }
    return reinterpret_cast<jlong>(session);
}

extern "C" JNIEXPORT jstring JNICALL
JNI(benchReason)(JNIEnv *env, jobject) {
    std::lock_guard<std::mutex> hold(lock);
    return utf(env, reason);
}

// Where the model runs: "<backend> · <device description>", e.g. "vulkan · Adreno (TM) 750".
extern "C" JNIEXPORT jstring JNICALL
JNI(benchDevice)(JNIEnv *env, jobject, jlong handle) {
    auto session = reinterpret_cast<transcribe_session *>(handle);
    const transcribe_model *model = session ? transcribe_get_model(session) : nullptr;
    if (!model) return utf(env, "");
    std::string where = transcribe_model_backend(model);
    transcribe_device_info info;
    transcribe_device_info_init(&info);
    if (transcribe_device_t device = transcribe_model_device(model); device && transcribe_device_get_info(device, &info) == TRANSCRIBE_OK)
        where += std::string(" · ") + (info.description && *info.description ? info.description : info.name ? info.name : "?");
    return utf(env, where);
}

// The last run's [mel, encoder, decoder] milliseconds.
extern "C" JNIEXPORT jfloatArray JNICALL
JNI(benchTimings)(JNIEnv *env, jobject, jlong handle) {
    transcribe_timings t;
    transcribe_timings_init(&t);
    float out[3] = {0, 0, 0};
    if (handle && transcribe_get_timings(reinterpret_cast<transcribe_session *>(handle), &t) == TRANSCRIBE_OK) {
        out[0] = t.mel_ms; out[1] = t.encode_ms; out[2] = t.decode_ms;
    }
    transcribe_reset_timings(reinterpret_cast<transcribe_session *>(handle));
    jfloatArray result = env->NewFloatArray(3);
    if (result) env->SetFloatArrayRegion(result, 0, 3, out);
    return result;
}

// The scheduler's splits since the last call, by backend ("Vulkan0 40, CPU 12"), then stops counting them.
extern "C" JNIEXPORT jstring JNICALL
JNI(benchSplits)(JNIEnv *env, jobject) {
    unsetenv("GGML_SCHED_DEBUG");
    std::lock_guard<std::mutex> hold(lock);
    std::string out;
    for (const auto &[name, count] : splits) out += (out.empty() ? "" : ", ") + name + " " + std::to_string(count);
    splits.clear();
    return utf(env, out);
}
