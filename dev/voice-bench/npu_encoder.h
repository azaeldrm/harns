#pragma once
#include <string>
// backend: the path of libQnnHtp.so. profile: a file prefix for ONNX Runtime's profile, or empty.
bool npu_open(const std::string &model_dir, const std::string &backend, const std::string &profile);
struct NpuTimes { double run_ms = 0, convert_ms = 0; };  // of the last window
NpuTimes npu_times();
void npu_close();
