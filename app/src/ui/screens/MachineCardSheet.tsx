import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useState, type ReactNode } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Text } from "@/ui/Text";
import Svg, { Circle } from "react-native-svg";
import { rangeColor } from "@harns/core/model/tones.js";
import { links } from "@/services/links";
import { readStats, type Stats } from "@/services/machine-stats";
import { gpuShort, readDetails, upFor, type Details } from "@/services/machine-details";
import { spaceFor, startTerminal } from "@/services/new-agent";
import { useMachines, useTerminals } from "@/stores";
import { Icon, type IconName } from "@/ui/Icon";
import { useTheme } from "@/ui/theme";

const GB = 1024 ** 3;
const gb = (b: number | null | undefined) => (b == null ? "?" : b / GB >= 1000 ? `${(b / GB / 1024).toFixed(1)} TB` : b / GB >= 100 ? `${Math.round(b / GB)} GB` : `${(b / GB).toFixed(1)} GB`);
const ok = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/**
 * A machine's card, with what the desktop's machine card shows: its system, uptime, tailnet address and hc version;
 * CPU, RAM and each GPU as rings (live, every 5 s); then the CPU's model, temperature, cores and load average, memory,
 * each GPU's VRAM, temperature and power, every disk and the board. Then starting an agent or a terminal there.
 */
export function MachineCardSheet() {
  const t = useTheme();
  const { machine } = useLocalSearchParams<{ machine: string }>();
  const m = useMachines((s) => s.machines.find((x) => x.id === machine));
  const terminals = useTerminals((s) => s.byMachine[machine]?.terminals);
  const [stats, setStats] = useState<Stats | null>(null);
  const [details, setDetails] = useState<Details | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    const conn = () => links.service(machine)?.conn;
    const tick = () => { const c = conn(); if (c) readStats(c).then((s) => live && setStats(s)).catch(() => {}); };
    const read = () => { const c = conn(); if (c) readDetails(c).then((d) => live && d && setDetails(d)).catch(() => {}); };
    tick(); read();
    const fast = setInterval(tick, 5000), slow = setInterval(read, 20000);
    return () => { live = false; clearInterval(fast); clearInterval(slow); };
  }, [machine]);

  const d = details;
  const gpuName = (i: number) => (d?.gpus[i]?.name ? gpuShort(d.gpus[i].name) : `GPU ${i + 1}`);
  const rings: [string, number | null][] = stats ? [["CPU", stats.cpu], ["RAM", stats.memory], ...stats.gpus.map((g, i) => [gpuName(i), g.load] as [string, number])] : [];
  const memUsed = d?.memory.total && d.memory.available != null ? d.memory.total - d.memory.available : null;
  const line1 = [d?.os || stats?.system, upFor(d?.uptime ?? null)].filter(Boolean).join(" · ");
  const line2 = [d?.ip, d?.hc && `hc ${d.hc}`].filter(Boolean).join(" · ");

  const newTerminal = async () => {
    const conn = links.service(machine)?.conn;
    if (!conn || busy) return;
    setBusy(true);
    try {
      const address = await startTerminal(conn, spaceFor(Object.values(terminals ?? {})));
      router.replace({ pathname: "/agent/[machine]/[address]", params: { machine, address } });
    } catch { setBusy(false); }
  };

  return (
    <ScrollView style={[styles.sheet, { backgroundColor: t.c.raised }]} contentContainerStyle={{ paddingBottom: 24 }} accessibilityLabel="Machine card">
      <View style={[styles.card, { backgroundColor: t.c.surface, borderColor: t.c.border }]}>
        <View style={styles.hd}>
          <View style={[styles.disc, { backgroundColor: t.c.hover }]}><Icon name="server" size={16} /></View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={{ color: t.c.foreground, fontSize: 16, fontWeight: "600" }} numberOfLines={1}>{m?.name}</Text>
            <Text style={{ color: t.c.idle, fontSize: 12 }} numberOfLines={1}>{line1 || "…"}</Text>
            {line2 ? <Text style={{ color: t.c.dim, fontSize: 12 }} numberOfLines={1}>{line2}</Text> : null}
          </View>
        </View>
        <View style={styles.rings}>
          {rings.map(([label, v], i) => <Ring key={`${label}-${i}`} label={label} value={v} />)}
        </View>
        {d && (
          <>
            <Section icon="cpu" title={d.cpu.model || "CPU"}>
              {ok(d.cpu.temp) && <Bar label="Temp" fill={d.cpu.temp} warn={70} crit={85} value={`${Math.round(d.cpu.temp)}°C`} />}
              <Note text={[d.cpu.cores && `${d.cpu.cores} cores`, d.cpu.threads && `${d.cpu.threads} threads`, d.load && `load ${d.load.map((x) => (ok(x) ? x.toFixed(2) : "–")).join(" ")}`].filter(Boolean).join(" · ")} />
            </Section>
            {d.memory.total ? (
              <Section icon="ram" title="Memory">
                <Bar label="Used" fill={memUsed != null ? (100 * memUsed) / d.memory.total : null} value={`${gb(memUsed)} / ${gb(d.memory.total)}`} />
              </Section>
            ) : null}
            {d.gpus.filter((g) => g.load != null || g.temp != null || g.memTotal).map((g, i) => (
              <Section key={`${g.name}-${i}`} icon="gpu" title={g.name}>
                {g.memTotal ? <Bar label="VRAM" fill={(100 * (g.memUsed ?? 0)) / g.memTotal} value={`${gb(g.memUsed)} / ${gb(g.memTotal)}`} /> : null}
                {ok(g.temp) && <Bar label="Temp" fill={g.temp} warn={70} crit={85} value={`${Math.round(g.temp)}°C`} />}
                {ok(g.power) && <Bar label="Power" fill={g.powerLimit ? (100 * g.power) / g.powerLimit : null} warn={85} crit={98}
                  value={g.powerLimit ? `${Math.round(g.power)} / ${Math.round(g.powerLimit)} W` : `${Math.round(g.power)} W`} />}
              </Section>
            ))}
            {d.disks.map((k) => (
              <Section key={k.mount} icon="usage" title={`Disk ${k.mount}`} a11y={`disk ${k.mount}`}>
                <Bar label="Used" fill={k.free != null ? (100 * (k.total - k.free)) / k.total : null} value={`${gb(k.free != null ? k.total - k.free : null)} / ${gb(k.total)}`} />
              </Section>
            ))}
            {d.board ? <Section icon="board" title="Board"><Note text={d.board} /></Section> : null}
          </>
        )}
        {!d && stats?.disks.map((k) => (
          <Section key={k.mount} icon="usage" title={`Disk ${k.mount}`} a11y={`disk ${k.mount}`}>
            <Bar label="Used" fill={(100 * k.used) / k.size} value={`${gb(k.used)} / ${gb(k.size)}`} />
          </Section>
        ))}
      </View>
      <Pressable accessibilityLabel="New agent here" onPress={() => router.replace({ pathname: "/new", params: { machine } })} style={styles.row}>
        <Icon name="bot-small" size={20} /><Text style={{ color: t.c.foreground, fontSize: 15 }}>New agent here</Text>
      </Pressable>
      <Pressable accessibilityLabel="New terminal" onPress={newTerminal} style={[styles.row, busy && { opacity: 0.5 }]}>
        <Icon name="terminal" size={20} /><Text style={{ color: t.c.foreground, fontSize: 15 }}>New terminal</Text>
      </Pressable>
    </ScrollView>
  );
}

function Ring({ label, value }: { label: string; value: number | null }) {
  const t = useTheme();
  const r = 24, c = 2 * Math.PI * r, share = Math.max(0, Math.min(1, (value ?? 0) / 100));
  return (
    <View style={styles.ring} accessibilityLabel={`${label} ${value == null ? "unknown" : Math.round(value) + "%"}`}>
      <Svg width={54} height={54} viewBox="0 0 60 60" style={{ transform: [{ rotate: "-90deg" }] }}>
        <Circle cx={30} cy={30} r={r} stroke={t.c.border} strokeWidth={5} fill="none" />
        <Circle cx={30} cy={30} r={r} stroke={rangeColor(t.c, share)} strokeWidth={5} fill="none" strokeLinecap="round" strokeDasharray={`${c}`} strokeDashoffset={c * (1 - share)} />
      </Svg>
      <Text style={[styles.ringValue, { color: t.c.foreground }]}>{value == null ? "–" : `${Math.round(value)}%`}</Text>
      <Text style={{ color: t.c.idle, fontSize: 11.5 }} numberOfLines={1}>{label}</Text>
    </View>
  );
}

function Section({ icon, title, a11y, children }: { icon: IconName; title: string; a11y?: string; children?: ReactNode }) {
  const t = useTheme();
  return (
    <View style={styles.section} accessibilityLabel={a11y}>
      <View style={styles.sectionHd}>
        <Icon name={icon} size={13} color={t.c.idle} />
        <Text style={{ flex: 1, color: t.c.foreground, fontSize: 13 }} numberOfLines={1}>{title}</Text>
      </View>
      {children}
    </View>
  );
}

/** Label, a bar that takes the room left, and the value at the right: never wider than the card. */
function Bar({ label, fill, value, warn = 80, crit = 95 }: { label: string; fill: number | null; value: string; warn?: number; crit?: number }) {
  const t = useTheme();
  const color = !ok(fill) ? t.c.dim : fill >= crit ? t.c.blocked : fill >= warn ? t.c.working : t.c.accent;
  return (
    <View style={styles.bar}>
      <Text style={[styles.barLabel, { color: t.c.dim }]}>{label}</Text>
      <View style={[styles.track, { backgroundColor: t.c.border }]}>
        {ok(fill) && <View style={{ width: `${Math.max(2, Math.min(100, fill))}%`, height: "100%", borderRadius: 2, backgroundColor: color }} />}
      </View>
      <Text style={[styles.barValue, { color: color === t.c.accent ? t.c.idle : color }]} numberOfLines={1}>{value}</Text>
    </View>
  );
}

function Note({ text }: { text: string }) {
  const t = useTheme();
  return text ? <Text style={[styles.note, { color: t.c.dim }]} numberOfLines={2}>{text}</Text> : null;
}

const styles = StyleSheet.create({
  sheet: { paddingTop: 16, paddingBottom: 24 },
  card: { margin: 16, marginTop: 0, padding: 14, borderRadius: 14, borderWidth: 1, gap: 12 },
  hd: { flexDirection: "row", alignItems: "center", gap: 12 },
  disc: { width: 30, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center" },
  rings: { flexDirection: "row", flexWrap: "wrap", gap: 14 },
  ring: { alignItems: "center", gap: 4, maxWidth: 72 },
  ringValue: { position: "absolute", top: 19, fontSize: 13, fontWeight: "600" },
  section: { gap: 4 },
  sectionHd: { flexDirection: "row", alignItems: "center", gap: 6 },
  bar: { flexDirection: "row", alignItems: "center", gap: 8, height: 18, paddingLeft: 19 },
  barLabel: { width: 44, fontSize: 11.5 },
  track: { flex: 1, height: 4, borderRadius: 2, overflow: "hidden" },
  barValue: { minWidth: 64, textAlign: "right", fontSize: 11.5 },
  note: { paddingLeft: 19, fontSize: 11.5 },
  row: { flexDirection: "row", alignItems: "center", gap: 14, height: 50, paddingHorizontal: 20 },
});
