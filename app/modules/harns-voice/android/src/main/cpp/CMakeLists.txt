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
#   transcribe-opencl.patch      makes ggml's OpenCL backend work for Whisper on the S24 Ultra's Adreno GPU (see its
#                                header): whole-tensor uploads, F16 embedding and conv stem, decoder attention on the GPU
include(ExternalProject)
find_program(PATCH_EXECUTABLE patch REQUIRED)

# The CPU features ggml compiles for. arm64: dotprod and fp16 arithmetic, which every phone this app is for has (the
# S24 Ultra's Snapdragon 8 Gen 3 is Armv9.2). Not i8mm by default: ggml turns tinyBLAS off whenever i8mm is on, and
# the Q5_K_M model's weights have no i8mm kernel (only Q6_K does), so its F16/F32 matrix products would lose more than
# the Q6_K ones gain. The voice benchmark's libharnsvoice_i8mm.so (bench-engines.cmake) is built the other way to
# measure that on the phone. x86_64 (the emulator): Android's own baseline, SSE4.2, nothing newer.
set(HARNS_ARM_ARCH "armv8.2-a+dotprod+fp16" CACHE STRING "GGML_CPU_ARM_ARCH for arm64-v8a")
if(ANDROID_ABI STREQUAL "arm64-v8a")
    set(CPU_ARGS -DGGML_CPU_ARM_ARCH=${HARNS_ARM_ARCH})
elseif(ANDROID_ABI STREQUAL "x86_64")
    set(CPU_ARGS -DTRANSCRIBE_X86_CONSERVATIVE=ON -DGGML_SSE42=ON)
else()
    message(FATAL_ERROR "harns-voice builds for arm64-v8a and x86_64 only, not ${ANDROID_ABI}")
endif()

# BENCHMARK (Settings › Voice input › Voice benchmark): extra engines, arm64 only, each its own JNI library so the
# dictation path keeps libharnsvoice.so as it is. -PharnsVoiceBench=false leaves them out.
option(HARNS_BENCH "Build the voice benchmark's extra engines (arm64-v8a)" ON)

# transcribe.cpp's source, fetched and patched once; every engine below builds from it.
ExternalProject_Add(transcribe_src
    URL https://codeload.github.com/anomalyco/transcribe.cpp/tar.gz/60bed89dab84f7c1fddc3a17ad7fa8a27ddfba19
    URL_HASH SHA256=45dbe23f9d061ba9182ff93770c61fa608cd53c8f3b6503c4efca1c9fd1045f6
    TLS_VERIFY ON
    PATCH_COMMAND ${PATCH_EXECUTABLE} -p1 -N -t -F0 -i ${CMAKE_CURRENT_LIST_DIR}/ggml-no-debugger.patch
        COMMAND ${PATCH_EXECUTABLE} -p1 -N -t -F0 -i ${CMAKE_CURRENT_LIST_DIR}/transcribe-whisper-only.patch
        COMMAND ${PATCH_EXECUTABLE} -p1 -N -t -F0 -i ${CMAKE_CURRENT_LIST_DIR}/transcribe-opencl.patch
    CONFIGURE_COMMAND "" BUILD_COMMAND "" INSTALL_COMMAND "")
ExternalProject_Get_Property(transcribe_src SOURCE_DIR)
set(TRANSCRIBE_SOURCE ${SOURCE_DIR})

# Only the JNI entry points are exported; unused code is dropped.
set(HIDDEN "-fvisibility=hidden -ffunction-sections -fdata-sections")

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

    add_library(${NAME} SHARED harnsvoice.cpp bench.cpp)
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

# What dictation uses (Whisper.kt).
harns_engine(harnsvoice Whisper CPU ${HARNS_ARM_ARCH} ARGS -DTRANSCRIBE_VULKAN=OFF)

if(ANDROID_ABI STREQUAL "arm64-v8a")
    # ─── Dictation on the GPU: OpenCL (libharnsvoice_opencl.so, arm64) ───
    # What dictation loads first (Whisper.kt: WhisperOpencl), the model on the Adreno GPU; libharnsvoice.so (the CPU) when
    # this library or the GPU isn't there. On the S24 Ultra: 11 s of speech in ~2.8 s against ~16 s on the CPU.
    # ggml's OpenCL backend (Qualcomm's Adreno kernels, embedded at build time; needs python3). transcribe.cpp has no OpenCL
    # switch of its own, but ggml's GGML_OPENCL builds it in and transcribe.cpp places a model on any registered GPU device
    # (Bench: AUTO with that device's handle). Khronos OpenCL-Headers (Apache-2.0); the ICD loader (Apache-2.0) is built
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

    harns_engine(harnsvoice_opencl WhisperOpencl CPU ${HARNS_ARM_ARCH} BACKEND ggml-opencl
        DEPENDS opencl_headers opencl_icd_loader
        ARGS -DTRANSCRIBE_VULKAN=OFF -DGGML_OPENCL=ON -DGGML_OPENCL_EMBED_KERNELS=ON -DGGML_OPENCL_USE_ADRENO_KERNELS=ON
            -DOpenCL_INCLUDE_DIR=${OPENCL_HEADERS} -DOpenCL_LIBRARY=${OPENCL_STUB}
        # a linker flag, not a library: Android Gradle packages every shared library a target links by path, and a packaged
        # libOpenCL.so would stand in for the phone's own
        LINK_OPTIONS -L${OPENCL_STUB_DIR} -lOpenCL)
    # harnsvoice.cpp's load() puts the model on this library's GPU device
    target_compile_definitions(harnsvoice_opencl PRIVATE HARNS_GPU=1)
endif()

if(HARNS_BENCH AND ANDROID_ABI STREQUAL "arm64-v8a")
    include(bench-engines.cmake)
endif()
