/**
 * BENCHMARK: Settings › Voice input › Voice benchmark. Runs the bundled clip through each configuration
 * (src/services/voice-bench.ts) and shows the table, with a button that copies it. Dictation keeps today's
 * configuration whatever this shows; once a winner is picked, this screen goes.
 */
import Constants from "expo-constants";
import * as Clipboard from "expo-clipboard";
import { router } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Platform, Pressable, ScrollView, StyleSheet, View } from "react-native";
import type { BenchModel } from "harns-voice";
import { BENCH_CONFIGS, RUNS, WARMUPS, forgetKept, keepRow, loadKept, seedEarlier, resultsText, rowCells, runBenchmark, whereLine, type BenchConfig, type BenchRow } from "@/services/voice-bench";
import { mmkvBacking } from "@/storage/mmkv";
import { sizeLabel } from "@/services/voice";
import { Icon } from "@/ui/Icon";
import { useTopInset } from "@/ui/insets";
import { Text } from "@/ui/Text";
import { useTheme } from "@/ui/theme";

const native = (): typeof import("harns-voice").HarnsVoice => require("harns-voice").HarnsVoice;

function benchModels(): BenchModel[] {
  try { return native().benchmarkModels(); } catch { return []; }
}

/** The extra models' line: what they are and where their download is. */
export function benchModelsLine(models: BenchModel[]): string {
  if (!models.length) return "No benchmark models in this build";
  return models.map((m) => {
    const name = m.id.toUpperCase();
    switch (m.status) {
      case "ready": return `${name} on this phone · ${sizeLabel(m.size)}`;
      case "downloading": return `${name} downloading ${m.percent}% · ${sizeLabel(m.bytes)} of ${sizeLabel(m.size)}`;
      case "waiting": return `${name} waiting for Wi-Fi · ${sizeLabel(m.size)}`;
      case "paused": return `${name} paused at ${m.percent}% · ${sizeLabel(m.size)}`;
      case "failed": return `${name} download stopped · ${sizeLabel(m.size)}`;
      default: return `${name} not downloaded · ${sizeLabel(m.size)}`;
    }
  }).join("\n");
}

/** The phone and build, for the copied results. */
function about() {
  const c = (Platform.constants ?? {}) as { Manufacturer?: string; Model?: string; Release?: string };
  const phone = [c.Manufacturer, c.Model, c.Release ? `Android ${c.Release}` : null].filter(Boolean).join(" ");
  const build = `harns ${Constants.expoConfig?.version ?? "?"}${process.env.EXPO_PUBLIC_COMMIT ? ` (${process.env.EXPO_PUBLIC_COMMIT})` : ""}`;
  return { phone, build, when: new Date().toISOString().slice(0, 16).replace("T", " ") };
}

export function VoiceBenchmarkScreen() {
  const t = useTheme();
  const top = useTopInset();
  const [models, setModels] = useState(benchModels);
  // what earlier runs finished, shown at once and not run again
  const [rows, setRows] = useState<BenchRow[]>(() => { seedEarlier(mmkvBacking()); const kept = loadKept(mmkvBacking()); return BENCH_CONFIGS.filter((c) => kept[c.id]).map((c) => kept[c.id]); });
  const [running, setRunning] = useState<{ config: BenchConfig; index: number; total: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [crashed, setCrashed] = useState<string[]>(() => { try { return native().benchmarkCrashed(); } catch { return []; } });
  const stop = useRef(false);

  useEffect(() => {
    let sub: { remove(): void } | null = null;
    try { sub = native().addListener("onBenchmarkModels", (e) => setModels(e.models)); } catch { /* no module */ }
    return () => {
      sub?.remove();
      // leaving the screen stops the benchmark
      stop.current = true;
      try { native().benchmarkStop(); } catch { /* no module */ }
    };
  }, []);

  const run = useCallback(async () => {
    stop.current = false;
    setBusy(true); setRows([]); setCopied(false);
    const store = mmkvBacking();
    try {
      await runBenchmark({
        native: native(),
        kept: loadKept(store),
        onStart: (config, index, total) => setRunning({ config, index, total }),
        onRow: (row) => { keepRow(store, row); setRows((r) => [...r, row]); },
        stopped: () => stop.current,
      });
    } finally {
      setRunning(null); setBusy(false);
    }
  }, []);

  const halt = () => { stop.current = true; try { native().benchmarkStop(); } catch { /* no module */ } };
  const copy = async () => { await Clipboard.setStringAsync(resultsText(rows, about())); setCopied(true); };
  const fresh = () => { forgetKept(mmkvBacking()); setRows([]); setCopied(false); };
  const keptCount = Object.keys(loadKept(mmkvBacking())).length;
  const retry = () => { try { native().benchmarkForgetCrashes(); } catch { /* no module */ } setCrashed([]); };
  const missing = models.filter((m) => m.status !== "ready");
  const extraBytes = missing.reduce((n, m) => n + m.size - m.bytes, 0);
  const remove = () => Alert.alert("Delete the benchmark models?", `Frees ${sizeLabel(models.reduce((n, m) => n + m.bytes, 0))}. Dictation's model stays.`, [
    { text: "Cancel", style: "cancel" },
    { text: "Delete", style: "destructive", onPress: () => void native().deleteBenchmarkModels().then(() => setModels(benchModels())).catch(() => {}) },
  ]);
  const link = (label: string, onPress: () => void, disabled = false) => (
    <Pressable key={label} onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }} hitSlop={8} style={{ opacity: disabled ? 0.4 : 1 }}>
      <Text style={{ color: t.c.accent, fontSize: 13.5 }}>{label}</Text>
    </Pressable>
  );

  return (
    <View style={{ flex: 1, backgroundColor: t.c.background, paddingTop: top }} accessibilityLabel="Voice benchmark">
      <View style={styles.bar}>
        <Pressable accessibilityLabel="Back" onPress={() => router.back()} style={styles.ib}><View style={{ transform: [{ rotate: "180deg" }] }}><Icon name="chevron-right" size={22} /></View></Pressable>
        <Text style={{ color: t.c.foreground, fontSize: 17, fontWeight: "600" }}>Voice benchmark</Text>
      </View>
      <ScrollView contentContainerStyle={styles.body}>
        <Text style={{ color: t.c.idle, fontSize: 12.5 }}>
          A benchmark for choosing how Whisper runs on this phone. It transcribes an 11 s clip with each configuration ({WARMUPS} warm-up, {RUNS} timed runs) and takes a few minutes; keep harns open. Dictation keeps using today's configuration.
        </Text>

        <Text style={[styles.h5, { color: t.c.idle }]}>Benchmark models</Text>
        <Text style={{ color: t.c.foreground, fontSize: 13 }} accessibilityLabel="Benchmark models state">{benchModelsLine(models)}</Text>
        <View style={styles.links}>
          {missing.some((m) => m.status === "absent" || m.status === "paused" || m.status === "failed")
            ? link(`Download benchmark models (${sizeLabel(extraBytes)})`, () => { native().downloadBenchmarkModels(false); setModels(benchModels()); }, busy) : null}
          {missing.some((m) => m.status === "waiting") ? link("Use mobile data", () => native().downloadBenchmarkModels(true)) : null}
          {models.some((m) => m.bytes > 0) ? link(models.every((m) => m.status === "ready") ? "Delete" : "Cancel download", remove, busy) : null}
        </View>
        <Text style={{ color: t.c.dim, fontSize: 11.5, marginTop: 4 }}>Without them, the Q5_K_M rows say unavailable (dictation now uses Q8_0). From Hugging Face, checked like the main model.</Text>

        <View style={[styles.links, { marginTop: 16 }]}>
          {busy ? link("Stop", halt) : link(keptCount ? `Run the rest (${keptCount} kept)` : "Run benchmark", () => void run())}
          {keptCount && !busy ? link("Start over", fresh) : null}
          {link(copied ? "Copied" : "Copy results", () => void copy(), busy || !rows.length)}
          {crashed.length && !busy ? link("Retry skipped", retry) : null}
        </View>
        {running ? (
          <Text style={{ color: t.c.idle, fontSize: 12.5, marginTop: 10 }} accessibilityLabel="Benchmark progress">
            Running {running.index + 1} of {running.total}: {running.config.label}…
          </Text>
        ) : null}

        {rows.length ? (
          <View style={[styles.table, { borderColor: t.c.lineSoft }]} accessibilityLabel="Benchmark results">
            <View style={[styles.tr, { borderBottomColor: t.c.lineSoft }]}>
              <Text style={[styles.th, styles.cfg, { color: t.c.idle }]}>Configuration</Text>
              <Text style={[styles.th, styles.num, { color: t.c.idle }]}>Load ms</Text>
              <Text style={[styles.th, styles.num, { color: t.c.idle }]}>Median ms</Text>
              <Text style={[styles.th, styles.num, { color: t.c.idle }]}>RTF</Text>
            </View>
            {rows.map((row) => {
              const c = rowCells(row);
              return (
                <View key={row.config.id} style={[styles.row, { borderBottomColor: t.c.lineSoft }]} accessibilityLabel={`Result ${row.config.label}`}>
                  <View style={styles.tr}>
                    <Text style={[styles.cfg, { color: t.c.foreground, fontSize: 12.5 }]}>{row.config.label}</Text>
                    {"unavailable" in c ? (
                      <Text style={[styles.unavailable, { color: t.c.blocked }]}>{c.unavailable}</Text>
                    ) : (
                      <>
                        <Text style={[styles.num, styles.td, { color: t.c.foreground, fontFamily: t.font.mono }]}>{c.load}</Text>
                        <Text style={[styles.num, styles.td, { color: t.c.foreground, fontFamily: t.font.mono }]}>{c.median}</Text>
                        <Text style={[styles.num, styles.td, { color: t.c.foreground, fontFamily: t.font.mono }]}>{c.rtf}</Text>
                      </>
                    )}
                  </View>
                  {row.ok ? (
                    <>
                      <Text style={{ color: t.c.idle, fontSize: 11 }}>{whereLine(row)}</Text>
                      <Text style={{ color: t.c.dim, fontSize: 11.5, fontStyle: "italic" }}>{row.text || "(no text)"}</Text>
                    </>
                  ) : null}
                </View>
              );
            })}
          </View>
        ) : null}
        {!rows.length && !busy ? (
          <Text style={{ color: t.c.dim, fontSize: 11.5, marginTop: 12 }}>{BENCH_CONFIGS.length} configurations: CPU (4, 6 and 8 threads; with i8mm), Q8_0, GPU through Vulkan and OpenCL.</Text>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: "row", alignItems: "center", paddingHorizontal: 6, height: 48 },
  ib: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  body: { padding: 18, paddingTop: 4, paddingBottom: 40 },
  h5: { marginTop: 18, marginBottom: 6, fontSize: 12, fontWeight: "500" },
  links: { flexDirection: "row", flexWrap: "wrap", gap: 18, marginTop: 8 },
  table: { marginTop: 14, borderTopWidth: 1 },
  tr: { flexDirection: "row", alignItems: "flex-start", gap: 6 },
  row: { paddingVertical: 8, borderBottomWidth: 1, gap: 3 },
  th: { fontSize: 11, paddingVertical: 6 },
  cfg: { flex: 1 },
  num: { width: 62, textAlign: "right" },
  td: { fontSize: 12.5 },
  unavailable: { flex: 1.3, fontSize: 11.5 },
});
