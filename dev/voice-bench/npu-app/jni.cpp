// The bench's main() for the test app: the same code as the adb binary, run as an ordinary installed app.
#include <jni.h>
#include <cstdio>
#include <cstdlib>
#include <string>
#include <vector>
int voice_bench_main(int argc, char **argv);

extern "C" JNIEXPORT jint JNICALL Java_dev_harns_npubench_Main_run(JNIEnv *env, jclass, jstring lib_dir, jstring out, jobjectArray args) {
    auto str = [&](jstring s) { const char *c = env->GetStringUTFChars(s, nullptr); std::string r = c; env->ReleaseStringUTFChars(s, c); return r; };
    // where the NPU's loader looks for libQnnHtpV75Skel.so; set before the first QNN call
    setenv("ADSP_LIBRARY_PATH", str(lib_dir).c_str(), 1);
    for (const char *k : {"GGML_OPENCL_XMEM_SDPA", "GGML_OPENCL_A7X_FA_MIXED"}) setenv(k, "1", 1);  // as harns sets them
    setenv("GGML_OPENCL_PRIORITY", "low", 1);
    const std::string o = str(out);
    setenv("GGML_OPENCL_KERNEL_CACHE_DIR", o.substr(0, o.find_last_of('/')).c_str(), 1);
    if (!std::freopen((o + ".jsonl").c_str(), "w", stdout) || !std::freopen((o + ".err").c_str(), "w", stderr)) return 90;
    std::vector<std::string> own = {"voice-bench"};
    for (jsize i = 0; i < env->GetArrayLength(args); ++i) own.push_back(str(static_cast<jstring>(env->GetObjectArrayElement(args, i))));
    std::vector<char *> argv;
    for (std::string &a : own) argv.push_back(a.data());
    const int code = voice_bench_main(static_cast<int>(argv.size()), argv.data());
    std::printf("{\"event\":\"exit\",\"code\":%d}\n", code);
    std::fflush(stdout); std::fflush(stderr);
    return code;
}
