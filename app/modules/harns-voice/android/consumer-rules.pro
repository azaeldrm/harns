# The engine libraries' JNI functions are found by class and method name: libharnsvoice.so's
# (Java_dev_azaeldrm_harns_voice_SpeechCpu_*) and libharnsvoice_opencl.so's (SpeechOpencl)
-keepclasseswithmembernames class dev.azaeldrm.harns.voice.SpeechCpu { native <methods>; }
-keepclasseswithmembernames class dev.azaeldrm.harns.voice.SpeechOpencl { native <methods>; }
