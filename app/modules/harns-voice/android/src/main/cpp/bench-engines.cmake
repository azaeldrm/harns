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
