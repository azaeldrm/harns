import { act, fireEvent, render } from "@testing-library/react-native";
import { emit } from "@/testing/harns-voice-mock";
import { BENCH_CONFIGS, BENCH_REFERENCE, keepRow } from "@/services/voice-bench";
import { VoiceBenchmarkScreen, benchModelsLine } from "./VoiceBenchmarkScreen";
import { mmkvBacking } from "@/storage/mmkv";

// BENCHMARK
jest.mock("expo-router", () => ({ router: { back: jest.fn(), push: jest.fn() } }));
jest.mock("expo-clipboard", () => ({ setStringAsync: jest.fn(async () => true) }));

const press = async (v: any, label: string) => act(async () => fireEvent.press(v.getByLabelText(label)));
const q8 = (o: object = {}) => ({ id: "q8_0", file: "whisper-large-v3-turbo-Q8_0.gguf", size: 886_381_728, bytes: 0, status: "absent", percent: 0, ...o });

describe("Voice benchmark", () => {
  // each test starts with nothing kept, unless it says otherwise
  beforeEach(() => { mmkvBacking().remove("voice-bench.rows"); });

  it("rows finished before show at once, and Run only runs the rest", async () => {
    keepRow(mmkvBacking(), { config: BENCH_CONFIGS[0], ok: true, loadMs: 50, medianMs: 15_000, rtf: 1.4, encodeMs: 14_000, decodeMs: 900,
      runsMs: [15_000], text: BENCH_REFERENCE, wer: 0, device: "CPU", splits: "" });
    const v = await render(<VoiceBenchmarkScreen />);
    expect(v.getByLabelText(`Result ${BENCH_CONFIGS[0].label}`)).toBeTruthy();
    expect(v.getByLabelText("Run the rest (1 kept)")).toBeTruthy();
    expect(v.getByLabelText("Start over")).toBeTruthy();
  });

  const { HarnsVoice } = require("harns-voice");
  afterEach(() => {
    HarnsVoice.benchmarkModels.mockReturnValue([q8()]);
    HarnsVoice.benchmarkRun.mockImplementation(async () => ({ ok: false, reason: "not on a phone" }));
    HarnsVoice.benchmarkCrashed.mockReturnValue([]);
  });

  it("says where the benchmark models are", () => {
    expect(benchModelsLine([q8()] as any)).toBe("Q8_0 not downloaded · 886 MB");
    expect(benchModelsLine([q8({ status: "downloading", percent: 40, bytes: 354_000_000 })] as any)).toBe("Q8_0 downloading 40% · 354 MB of 886 MB");
    expect(benchModelsLine([q8({ status: "ready", bytes: 886_381_728, percent: 100 })] as any)).toBe("Q8_0 on this phone · 886 MB");
    expect(benchModelsLine([])).toBe("No benchmark models in this build");
  });

  it("downloads the benchmark models only on a tap, showing their size, and follows the download", async () => {
    const v = await render(<VoiceBenchmarkScreen />);
    expect(HarnsVoice.downloadBenchmarkModels).not.toHaveBeenCalled();
    await press(v, "Download benchmark models (886 MB)");
    expect(HarnsVoice.downloadBenchmarkModels).toHaveBeenCalledWith(false);
    await act(async () => emit("onBenchmarkModels", { models: [q8({ status: "downloading", percent: 5, bytes: 44_000_000 })] }));
    expect(v.getByLabelText("Benchmark models state").props.children).toBe("Q8_0 downloading 5% · 44 MB of 886 MB");
  });

  it("deletes the benchmark models after asking", async () => {
    HarnsVoice.benchmarkModels.mockReturnValue([q8({ status: "ready", bytes: 886_381_728, percent: 100 })]);
    const { Alert } = require("react-native");
    jest.spyOn(Alert, "alert").mockImplementation((_t: any, _m: any, buttons: any) => buttons.find((b: any) => b.text === "Delete").onPress());
    const v = await render(<VoiceBenchmarkScreen />);
    await press(v, "Delete");
    expect(HarnsVoice.deleteBenchmarkModels).toHaveBeenCalled();
  });

  it("runs every configuration, shows each row (unavailable ones say why), and copies the table", async () => {
    HarnsVoice.benchmarkRun.mockImplementation(async (spec: any) => spec.engine === "cpu"
      ? { ok: true, loadMs: 900, runsMs: [2600, 2500, 2700], encodeMs: [1500, 1500, 1500], decodeMs: [900, 900, 900], text: BENCH_REFERENCE, device: "cpu · CPU", splits: "", status: "ok", audioMs: 11000 }
      : { ok: false, reason: "no GPU device (found: CPU)" });
    const v = await render(<VoiceBenchmarkScreen />);
    expect(v.getByLabelText("Copy results").props.accessibilityState?.disabled).toBe(true);
    await press(v, "Run benchmark");
    expect(HarnsVoice.benchmarkRun).toHaveBeenCalledTimes(BENCH_CONFIGS.filter((c) => !c.unavailable).length);
    expect(v.getByLabelText(`Result ${BENCH_CONFIGS[0].label}`)).toBeTruthy();
    expect(v.getAllByText("2600").length).toBeGreaterThan(0);
    expect(v.getAllByText("unavailable: no GPU device (found: CPU)").length).toBeGreaterThan(0);
    expect(v.getByText("unavailable: no public Q4_0 file of large-v3-turbo")).toBeTruthy();
    await press(v, "Copy results");
    const { setStringAsync } = require("expo-clipboard");
    const copied = setStringAsync.mock.calls.at(-1)[0] as string;
    expect(copied).toContain("| CPU · Q5_K_M · 6 threads (today) | 900 | 2600 | 0.24 |");
    expect(copied).toContain("unavailable: no GPU device (found: CPU)");
    expect(v.getByLabelText("Copied")).toBeTruthy();
  });

  it("offers to retry configurations that crashed the app last time", async () => {
    HarnsVoice.benchmarkCrashed.mockReturnValue(["vulkan-q5_k_m-6t"]);
    const v = await render(<VoiceBenchmarkScreen />);
    await press(v, "Retry skipped");
    expect(HarnsVoice.benchmarkForgetCrashes).toHaveBeenCalled();
    expect(v.queryByLabelText("Retry skipped")).toBeNull();
  });

  it("stops the benchmark when the screen closes", async () => {
    const v = await render(<VoiceBenchmarkScreen />);
    await v.unmount();
    expect(HarnsVoice.benchmarkStop).toHaveBeenCalled();
  });
});
