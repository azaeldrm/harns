import {
  BENCH_CONFIGS, BENCH_REFERENCE, RUNS, WARMUPS, cpuFallback, median, realTimeFactor, resultsText, rowCells, runBenchmark,
  toRow, whereLine, wordErrorRate, type BenchConfig, keepRow, loadKept, forgetKept, seedEarlier,
} from "./voice-bench";

const done = (o: object = {}) => ({
  ok: true as const, loadMs: 1234.4, runsMs: [3000, 2000, 2500], encodeMs: [1500, 1400, 1450], decodeMs: [900, 800, 850],
  text: BENCH_REFERENCE, device: "cpu · CPU", splits: "", status: "ok", audioMs: 11000, ...o,
});

describe("the benchmark's configurations", () => {
  it("start with today's (CPU, Q5_K_M, 6 threads), then 4 and 8 threads", () => {
    expect(BENCH_CONFIGS.slice(0, 3).map((c) => [c.engine, c.model, c.threads])).toEqual([["cpu", "q5_k_m", 6], ["cpu", "q5_k_m", 4], ["cpu", "q5_k_m", 8]]);
    expect(BENCH_CONFIGS[0].label).toMatch(/today/);
  });

  it("cover i8mm, Q8_0, Vulkan and OpenCL, with the GPU after every CPU run", () => {
    const ids = BENCH_CONFIGS.map((c) => c.id);
    expect(ids).toEqual(expect.arrayContaining(["i8mm-q5_k_m-6t", "cpu-q8_0-6t", "i8mm-q8_0-6t", "vulkan-q5_k_m-6t", "vulkan-q8_0-6t", "opencl-q5_k_m-6t", "opencl-q8_0-6t"]));
    const runnable = BENCH_CONFIGS.filter((c) => !c.unavailable);
    const firstGpu = runnable.findIndex((c) => c.gpu);
    expect(runnable.slice(firstGpu).every((c) => c.gpu)).toBe(true);
    expect(runnable.filter((c) => c.gpu).every((c) => c.engine === "vulkan" || c.engine === "opencl")).toBe(true);
  });

  it("have unique ids, and say why Q4_0 and the NPU can't run", () => {
    expect(new Set(BENCH_CONFIGS.map((c) => c.id)).size).toBe(BENCH_CONFIGS.length);
    expect(BENCH_CONFIGS.find((c) => c.id === "i8mm-q4_0")?.unavailable).toMatch(/no public Q4_0/);
    expect(BENCH_CONFIGS.find((c) => c.id === "npu-hexagon")?.unavailable).toMatch(/Hexagon SDK/);
  });
});

describe("the numbers", () => {
  it("median of odd and even counts", () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(median([])).toBeNaN();
  });

  it("real-time factor is time over audio length", () => {
    expect(realTimeFactor(2750, 11000)).toBe(0.25);
    expect(realTimeFactor(1, 0)).toBeNaN();
  });

  it("word error rate ignores case and punctuation and counts edits", () => {
    expect(wordErrorRate(BENCH_REFERENCE, BENCH_REFERENCE.toUpperCase().replace(/[,.]/g, ""))).toBe(0);
    expect(wordErrorRate("ask not what", "ask what")).toBeCloseTo(1 / 3);
    expect(wordErrorRate("ask not what", "ask not not what")).toBeCloseTo(1 / 3);
    expect(wordErrorRate("ask", "")).toBe(1);
    expect(wordErrorRate("", "")).toBe(0);
  });
});

describe("a row", () => {
  const cpu = BENCH_CONFIGS[0];
  const vulkan = BENCH_CONFIGS.find((c) => c.engine === "vulkan")!;

  it("reads load, median and RTF from the timed runs", () => {
    const row = toRow(cpu, done());
    expect(rowCells(row)).toEqual({ load: "1234", median: "2500", rtf: "0.23" });
    expect(whereLine(row)).toBe("enc 1450 · dec 850 ms · WER 0% · cpu · CPU");
  });

  it("says unavailable and why", () => {
    expect(rowCells(toRow(vulkan, { ok: false, reason: "no GPU device (found: CPU)" }))).toEqual({ unavailable: "unavailable: no GPU device (found: CPU)" });
  });

  it("tells a GPU run that fell back to the CPU from one that didn't", () => {
    const partly = toRow(vulkan, done({ device: "vulkan · Adreno (TM) 750", splits: "CPU 4, Vulkan0 9" }));
    expect(cpuFallback(partly)).toBe(true);
    expect(whereLine(partly)).toMatch(/some ops on the CPU \(splits: CPU 4, Vulkan0 9\)/);
    const all = toRow(vulkan, done({ splits: "Vulkan0 1" }));
    expect(cpuFallback(all)).toBe(false);
    expect(whereLine(all)).toMatch(/all on the GPU/);
    expect(cpuFallback(toRow(cpu, done({ splits: "CPU 1" })))).toBeNull();
  });

  it("copes with no text", () => {
    const row = toRow(cpu, done({ text: null }));
    expect(row.ok && row.text).toBe("");
    expect(row.ok && row.wer).toBe(1);
  });
});

describe("the copied results", () => {
  it("are a Markdown table with every configuration, unavailable ones included", () => {
    const rows = [toRow(BENCH_CONFIGS[0], done()), toRow(BENCH_CONFIGS[6], { ok: false, reason: "library didn't load: x | y" })];
    const text = resultsText(rows, { phone: "samsung SM-S928B", build: "harns 0.1.0 (abc1234)", when: "2026-12-04" });
    const lines = text.split("\n");
    expect(lines[0]).toBe("harns voice benchmark (2026-12-04)");
    expect(lines[1]).toBe("samsung SM-S928B · harns 0.1.0 (abc1234)");
    expect(text).toContain(`${WARMUPS} warm-up + ${RUNS} timed runs`);
    expect(text).toContain("| CPU · Q5_K_M · 6 threads (today) | 1234 | 2500 | 0.23 | 1450 | 850 | 0% | 3000, 2000, 2500 | cpu · CPU | — | And so my fellow Americans");
    // a | in a reason doesn't break the table
    expect(text).toContain("| GPU Vulkan · Q5_K_M · 6 threads | unavailable: library didn't load: x \\| y |");
    expect(lines.filter((l) => l.startsWith("| ")).length).toBe(3);
  });

  it("skip the phone line when nothing's known", () => {
    expect(resultsText([]).split("\n")[1]).toMatch(/^Clip:/);
  });
});

describe("running", () => {
  const configs: BenchConfig[] = [BENCH_CONFIGS[0], BENCH_CONFIGS[6], BENCH_CONFIGS.find((c) => c.unavailable)!];

  it("runs each configuration once with the warm-up and timed runs, and reports each row", async () => {
    const native = { benchmarkRun: jest.fn(async () => done()), benchmarkCrashed: jest.fn(() => []) };
    const onRow = jest.fn();
    const onStart = jest.fn();
    const rows = await runBenchmark({ native, configs, onRow, onStart });
    expect(native.benchmarkRun).toHaveBeenCalledTimes(2);
    expect(native.benchmarkRun).toHaveBeenNthCalledWith(1, { id: "cpu-q5_k_m-6t", engine: "cpu", model: "q5_k_m", threads: 6, gpu: false }, 1, 3);
    expect(native.benchmarkRun).toHaveBeenNthCalledWith(2, expect.objectContaining({ engine: "vulkan", gpu: true }), 1, 3);
    expect(onStart).toHaveBeenCalledWith(configs[0], 0, 3);
    expect(onRow).toHaveBeenCalledTimes(3);
    expect(rows.map((r) => r.ok)).toEqual([true, true, false]);
  });

  it("skips a configuration that crashed the app last time, and survives one that rejects", async () => {
    const native = {
      benchmarkRun: jest.fn(async (spec: { engine: string }) => { if (spec.engine === "cpu") throw new Error("boom"); return done(); }),
      benchmarkCrashed: jest.fn(() => ["vulkan-q5_k_m-6t"]),
    };
    const rows = await runBenchmark({ native, configs, onRow: () => {} });
    expect(native.benchmarkRun).toHaveBeenCalledTimes(1);
    expect(rows[0]).toMatchObject({ ok: false, reason: "boom" });
    expect(rows[1]).toMatchObject({ ok: false, reason: expect.stringMatching(/closed while it ran last time/) });
  });

  it("stops between configurations", async () => {
    let stop = false;
    const native = { benchmarkRun: jest.fn(async () => { stop = true; return done(); }), benchmarkCrashed: () => [] };
    const rows = await runBenchmark({ native, configs, onRow: () => {}, stopped: () => stop });
    expect(rows).toHaveLength(1);
  });
});

describe("kept rows", () => {
  const memory = () => { const m = new Map<string, string>(); return { getString: (k: string) => m.get(k), set: (k: string, v: string) => void m.set(k, v), remove: (k: string) => void m.delete(k) }; };
  const done = (id: string) => ({ ok: true as const, loadMs: 50, runsMs: [100, 110, 120], encodeMs: [90], decodeMs: [10], text: BENCH_REFERENCE, device: "CPU", splits: "", status: "ok", audioMs: 11_000, id });

  it("a finished row is kept, a failed one isn't, and a run after a crash only runs what's missing", async () => {
    const store = memory();
    const [a, b] = BENCH_CONFIGS;
    keepRow(store, toRow(a, done(a.id)));
    keepRow(store, { config: b, ok: false, reason: "boom" });
    expect(Object.keys(loadKept(store))).toEqual([a.id]);
    const benchmarkRun = jest.fn(async (spec: { id: string }) => done(spec.id));
    const rows = await runBenchmark({ native: { benchmarkRun, benchmarkCrashed: () => [] }, configs: [a, b], kept: loadKept(store), onRow: () => {} });
    expect(benchmarkRun.mock.calls.map(([s]) => s.id)).toEqual([b.id]);
    expect(rows.map((r) => r.config.id)).toEqual([a.id, b.id]);
  });

  it("the first run's rows stand in once; starting over forgets them for good", () => {
    const store = memory();
    seedEarlier(store);
    const kept = loadKept(store);
    expect(Object.keys(kept)).toEqual(["cpu-q5_k_m-6t", "cpu-q5_k_m-4t", "cpu-q5_k_m-8t", "i8mm-q5_k_m-6t", "cpu-q8_0-6t"]);
    expect(kept["cpu-q8_0-6t"]).toMatchObject({ ok: true, medianMs: 15862, wer: 0 });
    forgetKept(store);
    seedEarlier(store);
    expect(loadKept(store)).toEqual({});
  });
});
