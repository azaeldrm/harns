# BENCHMARK: the voice benchmark's extra engines (arm64-v8a only), each a JNI library of its own that only the benchmark
# loads (Bench.kt). Once the owner's results pick a winner, it becomes libharnsvoice.so's configuration and the rest of
# this file goes.
#
# Each Khronos dependency is fetched at a pinned commit and checked by SHA-256, like transcribe.cpp. Headers only, plus
# the OpenCL ICD loader, which is built only to link against and is not packaged (the phone's own libOpenCL.so answers
# at run time).

# ─── CPU with i8mm (libharnsvoice_i8mm.so) ───
# Armv8.6 int8 matrix multiply: ggml's Arm repack kernels for Q4_0/Q8_0 and the Q6_K i8mm path; tinyBLAS goes off.
harns_engine(harnsvoice_i8mm WhisperI8mm CPU armv8.6-a+dotprod+i8mm+fp16 ARGS -DTRANSCRIBE_VULKAN=OFF)

# ─── GPU through Vulkan (libharnsvoice_vulkan.so) ───
# vulkan.hpp comes from Vulkan-Headers (Apache-2.0 OR MIT), spirv.hpp from SPIRV-Headers (MIT); the NDK has neither.
# The NDK's glslc compiles the shaders (a host vulkan-shaders-gen drives it, built with the host's compiler), and the
# library links the NDK's libvulkan.so stub (ggml loads every other Vulkan entry point through vkGetInstanceProcAddr).
ExternalProject_Add(vulkan_headers
    URL https://codeload.github.com/KhronosGroup/Vulkan-Headers/tar.gz/b5c8f996196ba4aa6d8f97e52b5d3b6e70f7e4e2
    URL_HASH SHA256=7937d8ec21785736436d9ff52564db7d55992070b5ac98324472cce6e425a7ba
    TLS_VERIFY ON
    CONFIGURE_COMMAND "" BUILD_COMMAND "" INSTALL_COMMAND "")
ExternalProject_Get_Property(vulkan_headers SOURCE_DIR)
set(VULKAN_HEADERS ${SOURCE_DIR})
ExternalProject_Add(spirv_headers
    URL https://codeload.github.com/KhronosGroup/SPIRV-Headers/tar.gz/04f10f650d514df88b76d25e83db360142c7b174
    URL_HASH SHA256=1b220e3eec1714f0451b0e3652979bd280edf10893f617837b88e6359a804ded
    TLS_VERIFY ON
    CONFIGURE_COMMAND "" BUILD_COMMAND "" INSTALL_COMMAND "")
ExternalProject_Get_Property(spirv_headers SOURCE_DIR)
set(SPIRV_HEADERS ${SOURCE_DIR})
# ggml asks for SPIRV-Headers' CMake package only to know it's there; the headers come in by include path.
file(WRITE ${CMAKE_CURRENT_BINARY_DIR}/spirv-headers-config/SPIRV-HeadersConfig.cmake "set(SPIRV-Headers_FOUND TRUE)\n")

get_filename_component(NDK_ROOT ${CMAKE_TOOLCHAIN_FILE} DIRECTORY)
get_filename_component(NDK_ROOT ${NDK_ROOT}/../.. ABSOLUTE)
find_program(NDK_GLSLC glslc PATHS ${NDK_ROOT}/shader-tools/linux-x86_64 ${NDK_ROOT}/shader-tools/darwin-x86_64
    NO_DEFAULT_PATH NO_CMAKE_FIND_ROOT_PATH REQUIRED)
find_library(NDK_VULKAN vulkan REQUIRED)
# vulkan-shaders-gen runs on this machine: ggml builds it with the host's compiler (this toolchain file) and Ninja, which
# harns_engine's NINJA_ON_PATH puts on the build's PATH.
find_program(HOST_CC NAMES gcc clang cc NO_CMAKE_FIND_ROOT_PATH REQUIRED)
find_program(HOST_CXX NAMES g++ clang++ c++ NO_CMAKE_FIND_ROOT_PATH REQUIRED)
file(WRITE ${CMAKE_CURRENT_BINARY_DIR}/vulkan-host-toolchain.cmake
    "set(CMAKE_BUILD_TYPE Release)\nset(CMAKE_C_FLAGS -O2)\nset(CMAKE_CXX_FLAGS -O2)\n"
    "set(CMAKE_FIND_ROOT_PATH_MODE_PROGRAM NEVER)\nset(CMAKE_FIND_ROOT_PATH_MODE_LIBRARY NEVER)\n"
    "set(CMAKE_FIND_ROOT_PATH_MODE_INCLUDE NEVER)\nset(CMAKE_C_COMPILER \"${HOST_CC}\")\n"
    "set(CMAKE_CXX_COMPILER \"${HOST_CXX}\")\n")

# Shaders only for the types the benchmark's models hold (F32/F16 activations, Q5_K/Q6_K in Q5_K_M, Q8_0), and none for
# MoE: the rest would only add megabytes. An op on another type runs on the CPU instead.
harns_engine(harnsvoice_vulkan WhisperVulkan CPU ${HARNS_ARM_ARCH} BACKEND ggml-vulkan NINJA_ON_PATH
    DEPENDS vulkan_headers spirv_headers
    FLAGS "-isystem ${VULKAN_HEADERS}/include -isystem ${SPIRV_HEADERS}/include"
    ARGS -DTRANSCRIBE_VULKAN=ON -DVulkan_INCLUDE_DIR=${VULKAN_HEADERS}/include -DVulkan_LIBRARY=${NDK_VULKAN}
        -DVulkan_GLSLC_EXECUTABLE=${NDK_GLSLC} -DGGML_VULKAN_SHADERS_GEN_TOOLCHAIN=${CMAKE_CURRENT_BINARY_DIR}/vulkan-host-toolchain.cmake
        -DSPIRV-Headers_DIR=${CMAKE_CURRENT_BINARY_DIR}/spirv-headers-config
        "-DGGML_VULKAN_SHADER_TYPES=f32,f16,q8_0,q5_k,q6_k" -DGGML_VULKAN_MUL_MAT_ID=OFF
    LINK ${NDK_VULKAN})

# ─── GPU through OpenCL (libharnsvoice_opencl.so) ───
# ggml's OpenCL backend (Qualcomm's Adreno kernels, embedded at build time; needs python3). transcribe.cpp has no OpenCL
# switch of its own, but ggml's GGML_OPENCL builds it in and transcribe.cpp places a model on any registered GPU device
# (Bench: AUTO with that device's handle). Khronos OpenCL-Headers (Apache-2.0); the ICD loader (Apache-2.0) is built
# only to link against: the library needs libOpenCL.so, which Android lends an app that declares it
# (<uses-native-library android:name="libOpenCL.so" android:required="false"/>); on a phone without one this library
# doesn't load and the benchmark says so.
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
