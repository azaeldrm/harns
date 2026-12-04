# The engine libraries' JNI functions are found by class and method name: libharnsvoice.so's
# (Java_dev_azaeldrm_harns_voice_Whisper_*) and the voice benchmark's (WhisperI8mm, WhisperVulkan, WhisperOpencl)
-keepclasseswithmembernames class dev.azaeldrm.harns.voice.Whisper { native <methods>; }
-keepclasseswithmembernames class dev.azaeldrm.harns.voice.WhisperI8mm { native <methods>; }
-keepclasseswithmembernames class dev.azaeldrm.harns.voice.WhisperVulkan { native <methods>; }
-keepclasseswithmembernames class dev.azaeldrm.harns.voice.WhisperOpencl { native <methods>; }
