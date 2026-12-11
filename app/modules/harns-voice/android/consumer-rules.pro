# The engine libraries' JNI functions are found by class and method name: libharnsvoice.so's
# (Java_dev_azaeldrm_harns_voice_SpeechCpu_*), libharnsvoice_opencl.so's (SpeechOpencl),
# and libharnsvoice_npu.so's (SpeechNpu).
-keepclasseswithmembernames class dev.azaeldrm.harns.voice.SpeechCpu { native <methods>; }
-keepclasseswithmembernames class dev.azaeldrm.harns.voice.SpeechOpencl { native <methods>; }
-keepclasseswithmembernames class dev.azaeldrm.harns.voice.SpeechNpu { native <methods>; }
-keep interface dev.azaeldrm.harns.voice.CoherePrepareListener { void onProgress(java.lang.String, int, int, int, int); }
-keep class * implements dev.azaeldrm.harns.voice.CoherePrepareListener { void onProgress(java.lang.String, int, int, int, int); }
