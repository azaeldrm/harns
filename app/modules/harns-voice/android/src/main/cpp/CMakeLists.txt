cmake_minimum_required(VERSION 3.22)
project(harnsvoice LANGUAGES C CXX)

# On-phone speech to text: Anomaly's transcribe.cpp (MIT, with its vendored ggml), Whisper family only, built as static
# libraries into one JNI library, libharnsvoice.so. Adapted from Hex's Android build (github.com/anomalyco/hex,
# android/app/src/main/cpp/CMakeLists.txt, MIT; see the module's NOTICE).
#
# transcribe.cpp is fetched at a pinned commit, checked by SHA-256, and patched; a patch that no longer applies fails the
# build:
#   ggml-no-debugger.patch       (Hex's) ggml_abort prints its backtrace in process instead of forking gdb or lldb
#   transcribe-whisper-only.patch leaves only Whisper in the model registry, so the linker drops the other families
include(ExternalProject)
find_program(PATCH_EXECUTABLE patch REQUIRED)

# The CPU features ggml compiles for. arm64: dotprod and fp16 arithmetic, which every phone this app is for has (the
# S24 Ultra's Snapdragon 8 Gen 3 is Armv9.2). Not i8mm by default: ggml turns tinyBLAS off whenever i8mm is on, and
# the Q5_K_M model's weights have no i8mm kernel (only Q6_K does), so its F16/F32 matrix products would lose more than
# the Q6_K ones gain. -PharnsVoiceArmArch=armv8.6-a+dotprod+i8mm+fp16 builds the other way, to compare with
# transcribeFile. x86_64 (the emulator): Android's own baseline, SSE4.2, nothing newer.
set(HARNS_ARM_ARCH "armv8.2-a+dotprod+fp16" CACHE STRING "GGML_CPU_ARM_ARCH for arm64-v8a")
if(ANDROID_ABI STREQUAL "arm64-v8a")
    set(CPU_ARGS -DGGML_CPU_ARM_ARCH=${HARNS_ARM_ARCH})
elseif(ANDROID_ABI STREQUAL "x86_64")
    set(CPU_ARGS -DTRANSCRIBE_X86_CONSERVATIVE=ON -DGGML_SSE42=ON)
else()
    message(FATAL_ERROR "harns-voice builds for arm64-v8a and x86_64 only, not ${ANDROID_ABI}")
endif()

# Only the JNI entry points are exported; unused code is dropped.
set(HIDDEN "-fvisibility=hidden -ffunction-sections -fdata-sections")
ExternalProject_Add(transcribe_cpp
    URL https://codeload.github.com/anomalyco/transcribe.cpp/tar.gz/60bed89dab84f7c1fddc3a17ad7fa8a27ddfba19
    URL_HASH SHA256=45dbe23f9d061ba9182ff93770c61fa608cd53c8f3b6503c4efca1c9fd1045f6
    TLS_VERIFY ON
    PATCH_COMMAND ${PATCH_EXECUTABLE} -p1 -N -t -F0 -i ${CMAKE_CURRENT_LIST_DIR}/ggml-no-debugger.patch
        COMMAND ${PATCH_EXECUTABLE} -p1 -N -t -F0 -i ${CMAKE_CURRENT_LIST_DIR}/transcribe-whisper-only.patch
    CMAKE_ARGS -DCMAKE_TOOLCHAIN_FILE=${CMAKE_TOOLCHAIN_FILE} -DANDROID_ABI=${ANDROID_ABI}
        -DANDROID_PLATFORM=${ANDROID_PLATFORM} -DANDROID_STL=${ANDROID_STL}
        -DANDROID_SUPPORT_FLEXIBLE_PAGE_SIZES=${ANDROID_SUPPORT_FLEXIBLE_PAGE_SIZES}
        -DCMAKE_MAKE_PROGRAM=${CMAKE_MAKE_PROGRAM} -DCMAKE_BUILD_TYPE=Release -DCMAKE_POSITION_INDEPENDENT_CODE=ON
        "-DCMAKE_C_FLAGS=${HIDDEN}" "-DCMAKE_CXX_FLAGS=${HIDDEN} -fvisibility-inlines-hidden"
        -DTRANSCRIBE_BUILD_TESTS=OFF -DTRANSCRIBE_BUILD_EXAMPLES=OFF -DTRANSCRIBE_BUILD_TOOLS=OFF -DTRANSCRIBE_METAL=OFF
        -DTRANSCRIBE_VULKAN=OFF -DTRANSCRIBE_USE_SYSTEM_BLAS=OFF -DTRANSCRIBE_USE_OPENMP=OFF -DTRANSCRIBE_BUILD_SHARED=OFF
        -DTRANSCRIBE_GGML_BACKEND_DL=OFF -DTRANSCRIBE_INSTALL=OFF -DGGML_NATIVE=OFF -DGGML_OPENMP=OFF ${CPU_ARGS}
    INSTALL_COMMAND ""
    BUILD_BYPRODUCTS <BINARY_DIR>/src/libtranscribe.a <BINARY_DIR>/ggml/src/libggml.a
        <BINARY_DIR>/ggml/src/libggml-cpu.a <BINARY_DIR>/ggml/src/libggml-base.a)
ExternalProject_Get_Property(transcribe_cpp SOURCE_DIR BINARY_DIR)

add_library(harnsvoice SHARED harnsvoice.cpp)
add_dependencies(harnsvoice transcribe_cpp)
target_compile_features(harnsvoice PRIVATE cxx_std_17)
target_compile_options(harnsvoice PRIVATE -fvisibility=hidden)
target_include_directories(harnsvoice PRIVATE ${SOURCE_DIR}/include)
target_link_libraries(harnsvoice PRIVATE -Wl,--start-group ${BINARY_DIR}/src/libtranscribe.a ${BINARY_DIR}/ggml/src/libggml.a
    ${BINARY_DIR}/ggml/src/libggml-cpu.a ${BINARY_DIR}/ggml/src/libggml-base.a -Wl,--end-group android log)
target_link_options(harnsvoice PRIVATE -Wl,--gc-sections -Wl,--exclude-libs,ALL)
# (Hex's check) the library may not import calls that start, replace or trace a process or load a shared object, nor
# export anything but JNI entry points.
add_custom_command(TARGET harnsvoice POST_BUILD VERBATIM
    COMMAND ${CMAKE_COMMAND} -DNM=${CMAKE_NM} -DLIB=$<TARGET_FILE:harnsvoice> -P ${CMAKE_CURRENT_LIST_DIR}/check-imports.cmake)
