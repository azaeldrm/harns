#!/bin/bash
# build.sh <engine source> <host|android-cpu|android-opencl|android-npu> <out dir>: transcribe.cpp with harns-voice's options, and voice-bench.
# android-npu: android-opencl plus the NPU encoder, and libvoicebench.so for the test app; ORT=<unpacked onnxruntime-android-qnn>.
# The source must already have harns's ggml-no-debugger and transcribe-opencl patches (patch -p1).
set -euo pipefail
SRC=$(realpath "$1"); KIND=$2; mkdir -p "$3"; OUT=$(realpath "$3"); HERE=$(realpath "$(dirname "$0")")
SDK=${ANDROID_HOME:-$HOME/Android/Sdk}; CM=$SDK/cmake/3.22.1/bin; export PATH=$CM:$PATH
NDK=$SDK/ndk/27.1.12297006
ARGS=(-G Ninja -DCMAKE_BUILD_TYPE=Release -DCMAKE_POSITION_INDEPENDENT_CODE=ON -DTRANSCRIBE_BUILD_TESTS=OFF -DTRANSCRIBE_BUILD_EXAMPLES=OFF
  -DTRANSCRIBE_BUILD_TOOLS=OFF -DTRANSCRIBE_METAL=OFF -DTRANSCRIBE_VULKAN=OFF -DTRANSCRIBE_USE_SYSTEM_BLAS=OFF -DTRANSCRIBE_USE_OPENMP=OFF
  -DTRANSCRIBE_BUILD_SHARED=OFF -DTRANSCRIBE_GGML_BACKEND_DL=OFF -DTRANSCRIBE_INSTALL=OFF -DGGML_OPENMP=OFF)
CXX=g++; LINK=(-lpthread -ldl); GPU=(); NPU=()
if [ "$KIND" = host ]; then ARGS+=(-DGGML_NATIVE=ON)
else
  ARGS+=(-DCMAKE_TOOLCHAIN_FILE=$NDK/build/cmake/android.toolchain.cmake -DANDROID_ABI=arm64-v8a -DANDROID_PLATFORM=android-28
    -DANDROID_STL=c++_static -DGGML_NATIVE=OFF -DGGML_CPU_ARM_ARCH=${ARM_ARCH:-armv8.2-a+dotprod+fp16})
  CXX=$NDK/toolchains/llvm/prebuilt/linux-x86_64/bin/aarch64-linux-android28-clang++; LINK=(-static-libstdc++ -llog -ldl)
fi
if [ "$KIND" = android-opencl ] || [ "$KIND" = android-npu ]; then
  CL=$OUT/../opencl; mkdir -p "$CL"; CL=$(realpath "$CL")
  if [ ! -f "$CL/build/libOpenCL.so" ]; then
    get() { curl -fsSL -o "$CL/$1.tgz" "https://codeload.github.com/KhronosGroup/$1/tar.gz/$2"; echo "$3  $CL/$1.tgz" | sha256sum -c --quiet; mkdir -p "$CL/$1"; tar xzf "$CL/$1.tgz" -C "$CL/$1" --strip-components=1; }
    get OpenCL-Headers 8a97ebc88daa3495d6f57ec10bb515224400186f 211b3897f91136a9d4ceeb7b892cae88388408ff6c4d06428e9d3f0face2ee53
    get OpenCL-ICD-Loader ad770a1b64c6b8d5f2ed4e153f22e4f45939f27f 2af329e7873817e8d568e9716532b8958bf722aef5ffa693718e0a6b52e94059
    cmake -S "$CL/OpenCL-ICD-Loader" -B "$CL/build" -G Ninja -DCMAKE_TOOLCHAIN_FILE=$NDK/build/cmake/android.toolchain.cmake -DANDROID_ABI=arm64-v8a \
      -DANDROID_PLATFORM=android-28 -DCMAKE_BUILD_TYPE=Release -DOPENCL_ICD_LOADER_HEADERS_DIR="$CL/OpenCL-Headers" -DBUILD_TESTING=OFF -DENABLE_OPENCL_LAYERINFO=OFF
    cmake --build "$CL/build"
  fi
  ARGS+=(-DGGML_OPENCL=ON -DGGML_OPENCL_EMBED_KERNELS=ON -DGGML_OPENCL_USE_ADRENO_KERNELS=ON -DOpenCL_INCLUDE_DIR="$CL/OpenCL-Headers" -DOpenCL_LIBRARY="$CL/build/libOpenCL.so")
  GPU=("$OUT/ggml/src/ggml-opencl/libggml-opencl.a"); LINK+=(-L"$CL/build" -lOpenCL)
fi
cmake -S "$SRC" -B "$OUT" "${ARGS[@]}"
cmake --build "$OUT" -j "${JOBS:-12}"
if [ "$KIND" = android-npu ]; then NPU=(-DVOICE_BENCH_NPU -I"$ORT/headers" -I"$SRC/ggml/include" "$HERE/npu_encoder.cpp"); LINK+=("$ORT/jni/arm64-v8a/libonnxruntime.so"); fi
link() {
  $CXX -std=c++17 -O2 "$@" -I"$SRC/include" -I"$SRC/examples/common" "${NPU[@]}" "$HERE/bench.cpp" "$SRC/examples/common/wav.cpp" \
    -Wl,--start-group "$OUT/src/libtranscribe.a" "$OUT/ggml/src/libggml.a" "$OUT/ggml/src/libggml-cpu.a" "$OUT/ggml/src/libggml-base.a" "${GPU[@]}" -Wl,--end-group "${LINK[@]}"
}
link -o "$OUT/voice-bench"
if [ "$KIND" = android-npu ]; then link -shared -fPIC -Dmain=voice_bench_main "$HERE/npu-app/jni.cpp" -o "$OUT/libvoicebench.so"; fi
echo "BUILT $OUT/voice-bench"
