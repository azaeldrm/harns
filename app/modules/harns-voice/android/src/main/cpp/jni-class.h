#pragma once

// Each engine library (CMakeLists.txt's harns_engine) answers for its own Kotlin class: libharnsvoice.so for Whisper,
// the benchmark's libharnsvoice_<variant>.so for Whisper<Variant> (Bench.kt), so several can be loaded at once.
// JNI(load) names dev.azaeldrm.harns.voice.<HARNS_JNI_CLASS>.load.
#ifndef HARNS_JNI_CLASS
#define HARNS_JNI_CLASS Whisper
#endif
#define HARNS_PASTE_(a, b) a##b
#define HARNS_PASTE(a, b) HARNS_PASTE_(a, b)
#define HARNS_PASTE3(a, b, c) HARNS_PASTE(HARNS_PASTE(a, b), c)
#define HARNS_JNI_NAME(cls, name) HARNS_PASTE3(Java_dev_azaeldrm_harns_voice_, cls, HARNS_PASTE(_, name))
#define JNI(name) HARNS_JNI_NAME(HARNS_JNI_CLASS, name)
