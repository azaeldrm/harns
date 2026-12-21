cmake_minimum_required(VERSION 3.22)
project(harnsvoice LANGUAGES C CXX)

# On-phone speech to text: transcribe.cpp (MIT, with its vendored ggml), its Whisper and Cohere Transcribe 2 families
# only, built as static libraries into one JNI library, libharnsvoice.so. Adapted from Hex's Android build
# (github.com/anomalyco/hex, android/app/src/main/cpp/CMakeLists.txt, MIT; see the module's NOTICE).
#
# transcribe.cpp is fetched at a pinned commit (release 0.6.0), checked by SHA-256, and patched; a patch that no longer
# applies fails the build:
#   ggml-no-debugger.patch       (Hex's) ggml_abort prints its backtrace in process instead of forking gdb or lldb
#   transcribe-model-families.patch  leaves only Whisper and cohere_v2 in the model registry, so the linker drops the rest
#   transcribe-opencl.patch      makes ggml's OpenCL backend work for Whisper on the S24 Ultra's Adreno GPU (see its
#                                header): whole-tensor uploads, F16 embedding and conv stem, decoder attention on the GPU
#   transcribe-whisper-npu.patch adds per-session external encoder hook and skip_encoder weight loading for Whisper on the
#                                NPU (language detection and decoding read the NPU's cross-attention K/V)
#   transcribe-cohere-npu.patch  adds per-session external encoder hook and skip_encoder weight loading for Cohere
#                                Transcribe 2 (2B) on the NPU (CPU decoder reads the NPU's projected encoder output)
#   transcribe-cohere-hints.patch adds decoder phrase boost (vocabulary hints, boost 5.0, first-token 0.0) for Cohere
#                                Transcribe 2 (no context-text prompt)
include(ExternalProject)
find_program(PATCH_EXECUTABLE patch REQUIRED)

# The CPU features ggml compiles for. arm64: dotprod and fp16 arithmetic, which every phone this app is for has (the
# S24 Ultra's Snapdragon 8 Gen 3 is Armv9.2). Not i8mm by default: ggml turns tinyBLAS off whenever i8mm is on, and
# the Q5_K_M model's weights had no i8mm kernel (only Q6_K does), so its F16/F32 matrix products would lose more than
# the Q6_K ones gain (Q8_0, the model now, wasn't measured with it). x86_64 (the emulator): Android's own baseline, SSE4.2, nothing newer.
set(HARNS_ARM_ARCH "armv8.2-a+dotprod+fp16" CACHE STRING "GGML_CPU_ARM_ARCH for arm64-v8a")
if(ANDROID_ABI STREQUAL "arm64-v8a")
    set(CPU_ARGS -DGGML_CPU_ARM_ARCH=${HARNS_ARM_ARCH})
elseif(ANDROID_ABI STREQUAL "x86_64")
    set(CPU_ARGS -DTRANSCRIBE_X86_CONSERVATIVE=ON -DGGML_SSE42=ON)
else()
    message(FATAL_ERROR "harns-voice builds for arm64-v8a and x86_64 only, not ${ANDROID_ABI}")
endif()

# transcribe.cpp's source, fetched and patched once; every engine below builds from it.
ExternalProject_Add(transcribe_src
    URL https://codeload.github.com/handy-computer/transcribe.cpp/tar.gz/fcdf11ce393741db1bf7a84c9d3b6d74c6684866
    URL_HASH SHA256=2549f11a50447b95db742844b0c1f7c9eb4a9fa9408aa23ff800e34aa7a1a8a2
    TLS_VERIFY ON
    PATCH_COMMAND ${PATCH_EXECUTABLE} -p1 -N -t -F0 -i ${CMAKE_CURRENT_LIST_DIR}/ggml-no-debugger.patch
        COMMAND ${PATCH_EXECUTABLE} -p1 -N -t -F0 -i ${CMAKE_CURRENT_LIST_DIR}/transcribe-model-families.patch
        COMMAND ${PATCH_EXECUTABLE} -p1 -N -t -F0 -i ${CMAKE_CURRENT_LIST_DIR}/transcribe-opencl.patch
        COMMAND ${PATCH_EXECUTABLE} -p1 -N -t -F0 -i ${CMAKE_CURRENT_LIST_DIR}/transcribe-whisper-npu.patch
        COMMAND ${PATCH_EXECUTABLE} -p1 -N -t -F0 -i ${CMAKE_CURRENT_LIST_DIR}/transcribe-cohere-npu.patch
        COMMAND ${PATCH_EXECUTABLE} -p1 -N -t -F0 -i ${CMAKE_CURRENT_LIST_DIR}/transcribe-cohere-hints.patch
    CONFIGURE_COMMAND "" BUILD_COMMAND "" INSTALL_COMMAND "")
ExternalProject_Get_Property(transcribe_src SOURCE_DIR)
set(TRANSCRIBE_SOURCE ${SOURCE_DIR})

# Only the JNI entry points are exported; unused code is dropped. Asserts name source files from the build folder on, so
# the library doesn't carry the path of the computer that built it.
set(HIDDEN "-fvisibility=hidden -ffunction-sections -fdata-sections -ffile-prefix-map=${CMAKE_CURRENT_BINARY_DIR}=.")

# harns_engine(<library> <JNI class> CPU <GGML_CPU_ARM_ARCH> [BACKEND <ggml backend library>] [ARGS <cmake args>...]
#              [LINK <libraries>...] [LINK_OPTIONS <linker flags>...] [DEPENDS <targets>...] [FLAGS <extra C/C++ flags>]
#              [NINJA_ON_PATH])
# builds transcribe.cpp once more with those options and links it into lib<library>.so, whose JNI functions belong to
# dev.azaeldrm.harns.voice.<JNI class>.
function(harns_engine NAME CLASS)
    cmake_parse_arguments(E "NINJA_ON_PATH" "CPU;BACKEND;FLAGS" "ARGS;LINK;LINK_OPTIONS;DEPENDS" ${ARGN})
    if(ANDROID_ABI STREQUAL "arm64-v8a")
        set(cpu -DGGML_CPU_ARM_ARCH=${E_CPU})
    else()
        set(cpu ${CPU_ARGS})
    endif()
    set(build "")
    if(E_NINJA_ON_PATH)
        # a nested CMake build (ggml's host tools) looks for Ninja on the PATH
        get_filename_component(ninja_dir ${CMAKE_MAKE_PROGRAM} DIRECTORY)
        set(build BUILD_COMMAND ${CMAKE_COMMAND} -E env "PATH=${ninja_dir}:$ENV{PATH}" ${CMAKE_COMMAND} --build <BINARY_DIR>)
    endif()
    set(byproducts <BINARY_DIR>/src/libtranscribe.a <BINARY_DIR>/ggml/src/libggml.a <BINARY_DIR>/ggml/src/libggml-cpu.a
        <BINARY_DIR>/ggml/src/libggml-base.a)
    if(E_BACKEND)
        list(APPEND byproducts <BINARY_DIR>/ggml/src/${E_BACKEND}/lib${E_BACKEND}.a)
    endif()
    ExternalProject_Add(${NAME}_tc
        SOURCE_DIR ${TRANSCRIBE_SOURCE}
        DOWNLOAD_COMMAND ${CMAKE_COMMAND} -E true
        DEPENDS transcribe_src ${E_DEPENDS}
        CMAKE_ARGS -DCMAKE_TOOLCHAIN_FILE=${CMAKE_TOOLCHAIN_FILE} -DANDROID_ABI=${ANDROID_ABI}
            -DANDROID_PLATFORM=${ANDROID_PLATFORM} -DANDROID_STL=${ANDROID_STL}
            -DANDROID_SUPPORT_FLEXIBLE_PAGE_SIZES=${ANDROID_SUPPORT_FLEXIBLE_PAGE_SIZES}
            -DCMAKE_MAKE_PROGRAM=${CMAKE_MAKE_PROGRAM} -DCMAKE_BUILD_TYPE=Release -DCMAKE_POSITION_INDEPENDENT_CODE=ON
            "-DCMAKE_C_FLAGS=${HIDDEN} ${E_FLAGS}" "-DCMAKE_CXX_FLAGS=${HIDDEN} -fvisibility-inlines-hidden ${E_FLAGS}"
            -DTRANSCRIBE_BUILD_TESTS=OFF -DTRANSCRIBE_BUILD_EXAMPLES=OFF -DTRANSCRIBE_BUILD_TOOLS=OFF -DTRANSCRIBE_METAL=OFF
            -DTRANSCRIBE_USE_SYSTEM_BLAS=OFF -DTRANSCRIBE_USE_OPENMP=OFF -DTRANSCRIBE_BUILD_SHARED=OFF
            -DTRANSCRIBE_GGML_BACKEND_DL=OFF -DTRANSCRIBE_INSTALL=OFF -DGGML_NATIVE=OFF -DGGML_OPENMP=OFF ${cpu} ${E_ARGS}
        ${build}
        INSTALL_COMMAND ""
        BUILD_BYPRODUCTS ${byproducts})
    ExternalProject_Get_Property(${NAME}_tc BINARY_DIR)
    set(libs ${BINARY_DIR}/src/libtranscribe.a ${BINARY_DIR}/ggml/src/libggml.a ${BINARY_DIR}/ggml/src/libggml-cpu.a
        ${BINARY_DIR}/ggml/src/libggml-base.a)
    if(E_BACKEND)
        list(APPEND libs ${BINARY_DIR}/ggml/src/${E_BACKEND}/lib${E_BACKEND}.a)
    endif()

    add_library(${NAME} SHARED harnsvoice.cpp)
    add_dependencies(${NAME} ${NAME}_tc)
    target_compile_features(${NAME} PRIVATE cxx_std_17)
    target_compile_options(${NAME} PRIVATE -fvisibility=hidden)
    target_compile_definitions(${NAME} PRIVATE HARNS_JNI_CLASS=${CLASS})
    target_include_directories(${NAME} PRIVATE ${TRANSCRIBE_SOURCE}/include)
    target_link_libraries(${NAME} PRIVATE -Wl,--start-group ${libs} -Wl,--end-group ${E_LINK} android log)
    target_link_options(${NAME} PRIVATE -Wl,--gc-sections -Wl,--exclude-libs,ALL ${E_LINK_OPTIONS})
    # (Hex's check) the library may not import calls that start, replace or trace a process or load a shared object, nor
    # export anything but JNI entry points.
    add_custom_command(TARGET ${NAME} POST_BUILD VERBATIM
        COMMAND ${CMAKE_COMMAND} -DNM=${CMAKE_NM} -DLIB=$<TARGET_FILE:${NAME}> -P ${CMAKE_CURRENT_LIST_DIR}/check-imports.cmake)
endfunction()

# Dictation on the CPU (Engine.kt: SpeechCpu): Whisper when the GPU isn't available (and on x86_64).
harns_engine(harnsvoice SpeechCpu CPU ${HARNS_ARM_ARCH} ARGS -DTRANSCRIBE_VULKAN=OFF)

if(ANDROID_ABI STREQUAL "arm64-v8a")
    # ─── Dictation on the GPU: OpenCL (libharnsvoice_opencl.so, arm64) ───
    # What Whisper loads on first (Engine.kt: SpeechOpencl), the model on the Adreno GPU; libharnsvoice.so (the CPU) when
    # this library or the GPU isn't there. On the S24 Ultra: 11 s of speech in ~2.8 s against ~16 s on the CPU.
    # ggml's OpenCL backend (Qualcomm's Adreno kernels, embedded at build time; needs python3). transcribe.cpp has no OpenCL
    # switch of its own, but ggml's GGML_OPENCL builds it in and transcribe.cpp places a model on any registered GPU device
    # (harnsvoice.cpp's load() with HARNS_GPU). Khronos OpenCL-Headers (Apache-2.0); the ICD loader (Apache-2.0) is built
    # only to link against: the library needs libOpenCL.so, which Android lends an app that declares it
    # (<uses-native-library android:name="libOpenCL.so" android:required="false"/>); on a phone without one this library
    # doesn't load and dictation uses the CPU library.
    ExternalProject_Add(opencl_headers
        URL https://codeload.github.com/KhronosGroup/OpenCL-Headers/tar.gz/8a97ebc88daa3495d6f57ec10bb515224400186f
        URL_HASH SHA256=211b3897f91136a9d4ceeb7b892cae88388408ff6c4d06428e9d3f0face2ee53
        TLS_VERIFY ON
        CONFIGURE_COMMAND "" BUILD_COMMAND "" INSTALL_COMMAND "")
    ExternalProject_Get_Property(opencl_headers SOURCE_DIR)
    set(OPENCL_HEADERS ${SOURCE_DIR})
    ExternalProject_Add(opencl_icd_loader
        URL https://codeload.github.com/KhronosGroup/OpenCL-ICD-Loader/tar.gz/ad770a1b64c6b8d5f2ed4e153f22e4f45939f27f
        URL_HASH SHA256=2af329e7873817e8d568e9716532b8958bf722aef5ffa693718e0a6b52e94059
        TLS_VERIFY ON
        DEPENDS opencl_headers
        CMAKE_ARGS -DCMAKE_TOOLCHAIN_FILE=${CMAKE_TOOLCHAIN_FILE} -DANDROID_ABI=${ANDROID_ABI}
            -DANDROID_PLATFORM=${ANDROID_PLATFORM} -DANDROID_STL=${ANDROID_STL}
            -DANDROID_SUPPORT_FLEXIBLE_PAGE_SIZES=${ANDROID_SUPPORT_FLEXIBLE_PAGE_SIZES}
            -DCMAKE_MAKE_PROGRAM=${CMAKE_MAKE_PROGRAM} -DCMAKE_BUILD_TYPE=Release
            -DOPENCL_ICD_LOADER_HEADERS_DIR=${OPENCL_HEADERS} -DBUILD_TESTING=OFF -DENABLE_OPENCL_LAYERINFO=OFF
        INSTALL_COMMAND ""
        BUILD_BYPRODUCTS <BINARY_DIR>/libOpenCL.so)
    ExternalProject_Get_Property(opencl_icd_loader BINARY_DIR)
    set(OPENCL_STUB ${BINARY_DIR}/libOpenCL.so)
    set(OPENCL_STUB_DIR ${BINARY_DIR})

    harns_engine(harnsvoice_opencl SpeechOpencl CPU ${HARNS_ARM_ARCH} BACKEND ggml-opencl
        DEPENDS opencl_headers opencl_icd_loader
        ARGS -DTRANSCRIBE_VULKAN=OFF -DGGML_OPENCL=ON -DGGML_OPENCL_EMBED_KERNELS=ON -DGGML_OPENCL_USE_ADRENO_KERNELS=ON
            # Qualcomm's prebuilt kernels are only published for Windows, and looking for them imports dlopen
            -DGGML_OPENCL_USE_ADRENO_BIN_KERNELS=OFF
            -DOpenCL_INCLUDE_DIR=${OPENCL_HEADERS} -DOpenCL_LIBRARY=${OPENCL_STUB}
        # a linker flag, not a library: Android Gradle packages every shared library a target links by path, and a packaged
        # libOpenCL.so would stand in for the phone's own
        LINK_OPTIONS -L${OPENCL_STUB_DIR} -lOpenCL)
    # harnsvoice.cpp's load() puts the model on this library's GPU device
    target_compile_definitions(harnsvoice_opencl PRIVATE HARNS_GPU=1)

    # ─── Encoders on the NPU (libharnsvoice_npu.so, arm64) ───
    # Separate library so plain Whisper never loads ONNX Runtime. Fetches pinned Maven Central AARs and
    # unpacks only the arm64 native libraries and ONNX Runtime headers (never a Gradle dependency: ONNX Runtime's AAR
    # adds the INTERNET permission and a telemetry provider). Includes libQnnHtpPrepare.so for on-device QNN context
    # compilation of Cohere 2B ONNX parts. When moving these pins, also update the notice pins in android/build.gradle,
    # LICENSES.md, NOTICE and app/scripts/release-check.sh.
    ExternalProject_Add(ort_qnn
        URL https://repo1.maven.org/maven2/com/microsoft/onnxruntime/onnxruntime-android-qnn/1.29.0/onnxruntime-android-qnn-1.29.0.aar
        URL_HASH SHA256=cc4cfd72a47703aee65d8e6ce7448fa7488e3fff6556f9d6d354ec1687347cfd
        TLS_VERIFY ON
        DOWNLOAD_NO_EXTRACT 1
        CONFIGURE_COMMAND ${CMAKE_COMMAND} -E make_directory <BINARY_DIR>
            COMMAND ${CMAKE_COMMAND} -E chdir <BINARY_DIR> ${CMAKE_COMMAND} -E tar xf <DOWNLOADED_FILE>
                headers jni/arm64-v8a/libonnxruntime.so
        BUILD_COMMAND ""
        INSTALL_COMMAND ""
        BUILD_BYPRODUCTS <BINARY_DIR>/jni/arm64-v8a/libonnxruntime.so)
    ExternalProject_Get_Property(ort_qnn BINARY_DIR)
    set(ORT_HEADERS ${BINARY_DIR}/headers)
    set(ORT_LIB_DIR ${BINARY_DIR}/jni/arm64-v8a)
    set(ORT_LIB ${ORT_LIB_DIR}/libonnxruntime.so)

    set(QNN_LIBS libQnnHtp.so libQnnHtpPrepare.so libQnnHtpV75Stub.so libQnnHtpV75Skel.so libQnnSystem.so)
    set(QNN_ARCHIVE_PATHS)
    set(QNN_BYPRODUCTS)
    foreach(lib IN LISTS QNN_LIBS)
        list(APPEND QNN_ARCHIVE_PATHS jni/arm64-v8a/${lib})
        list(APPEND QNN_BYPRODUCTS <BINARY_DIR>/jni/arm64-v8a/${lib})
    endforeach()
    ExternalProject_Add(qnn_runtime
        URL https://repo1.maven.org/maven2/com/qualcomm/qti/qnn-runtime/2.52.0/qnn-runtime-2.52.0.aar
        URL_HASH SHA256=02fb79bc70368e86a27c4d26f54cb030f51575f18ee1cc9bd5f2fdf195b30f6c
        TLS_VERIFY ON
        DOWNLOAD_NO_EXTRACT 1
        CONFIGURE_COMMAND ${CMAKE_COMMAND} -E make_directory <BINARY_DIR>
            COMMAND ${CMAKE_COMMAND} -E chdir <BINARY_DIR> ${CMAKE_COMMAND} -E tar xf <DOWNLOADED_FILE>
                ${QNN_ARCHIVE_PATHS}
        BUILD_COMMAND ""
        INSTALL_COMMAND ""
        BUILD_BYPRODUCTS ${QNN_BYPRODUCTS})
    ExternalProject_Get_Property(qnn_runtime BINARY_DIR)
    set(QNN_LIB_DIR ${BINARY_DIR}/jni/arm64-v8a)

    add_library(harnsvoice_npu SHARED npu_encoder.cpp)
    add_dependencies(harnsvoice_npu ort_qnn qnn_runtime)
    target_compile_features(harnsvoice_npu PRIVATE cxx_std_17)
    target_compile_options(harnsvoice_npu PRIVATE -fvisibility=hidden -fvisibility-inlines-hidden)
    target_include_directories(harnsvoice_npu PRIVATE ${ORT_HEADERS})
    target_link_libraries(harnsvoice_npu PRIVATE log)
    target_link_options(harnsvoice_npu PRIVATE -Wl,--gc-sections -Wl,--exclude-libs,ALL -L${ORT_LIB_DIR} -lonnxruntime)
    # Package libonnxruntime.so and the HTP v75 QNN runtime libraries alongside libharnsvoice_npu.so so Android
    # extracts them into nativeLibraryDir (ADSP_LIBRARY_PATH for the DSP skeleton).
    add_custom_command(TARGET harnsvoice_npu POST_BUILD VERBATIM
        COMMAND ${CMAKE_COMMAND} -DNM=${CMAKE_NM} -DLIB=$<TARGET_FILE:harnsvoice_npu> -P ${CMAKE_CURRENT_LIST_DIR}/check-imports.cmake
        COMMAND ${CMAKE_COMMAND} -E copy_if_different
            ${ORT_LIB}
            ${QNN_LIB_DIR}/libQnnHtp.so
            ${QNN_LIB_DIR}/libQnnHtpPrepare.so
            ${QNN_LIB_DIR}/libQnnHtpV75Stub.so
            ${QNN_LIB_DIR}/libQnnHtpV75Skel.so
            ${QNN_LIB_DIR}/libQnnSystem.so
            $<TARGET_FILE_DIR:harnsvoice_npu>)
endif()
