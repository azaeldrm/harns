# The engine libraries' JNI functions are found by class and method name: libharnsvoice.so's
# (Java_dev_azaeldrm_harns_voice_Whisper_*) and libharnsvoice_opencl.so's (WhisperOpencl)
-keepclasseswithmembernames class dev.azaeldrm.harns.voice.Whisper { native <methods>; }
-keepclasseswithmembernames class dev.azaeldrm.harns.voice.WhisperOpencl { native <methods>; }
