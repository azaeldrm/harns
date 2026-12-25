import { useLocalSearchParams } from "expo-router";
import { useContext, useEffect, useState, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { Text } from "@/ui/Text";
import Svg, { Circle } from "react-native-svg";
import { rangeColor, remainingColor } from "@harns/core/model/tones.js";
import { links } from "@/services/links";
import { readStats, type Stats } from "@/services/machine-stats";
import { gpuShort, readDetails, upFor, type Details } from "@/services/machine-details";
import { readPhoneDetails, type PhoneDetails } from "@/services/phone-details";
import { useMachines } from "@/stores";
import { Icon, type IconName } from "@/ui/Icon";
import { PaneSheetScroll } from "@/ui/PaneSheet";
import { useTheme } from "@/ui/theme";
import { ScrollView, stillTrack } from "@/ui/still";

const GB = 1024 ** 3;
const gb = (b: number | null | undefined) => (b == null ? "?" : b / GB >= 1000 ? `${(b / GB / 1024).toFixed(1)} TB` : b / GB >= 100 ? `${Math.round(b / GB)} GB` : `${(b / GB).toFixed(1)} GB`);
const ok = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const usedOf = (total: number | null | undefined, available: number | null | undefined) => (total && available != null ? Math.max(0, total - available) : null);
const pctOf = (used: number | null, total: number | null | undefined) => (used != null && total ? (100 * used) / total : null);

type RingItem = { label: string; value: number | null; remaining?: boolean };

/**
 * A machine's card, with what the desktop's machine card shows: its system, uptime, tailnet address and hc version;
 * CPU, RAM and each GPU as rings (live, every 5 s); then the CPU's model, temperature, cores and load average, memory,
 * each GPU's VRAM, temperature and power, every disk and the board. For "This phone" (`m.local`), Android blocks the
 * shell probes, so hardware, battery and harns's own toolset status are read natively instead. Starting something
 * there is the machine row's + menu. Opens as a native sheet on phones and inside `PaneSheet` in the middle pane on tablets.
 */
export function MachineCardSheet({ machine: machineProp, inPane }: { machine?: string; inPane?: boolean } = {}) {
  const t = useTheme();
  const params = useLocalSearchParams<{ machine: string }>();
  const machine = machineProp ?? params.machine;
  const reportScroll = useContext(PaneSheetScroll);
  const pane = inPane ?? Boolean(reportScroll);
  const m = useMachines((s) => s.machines.find((x) => x.id === machine));
  const isLocal = Boolean(m?.local);
  const localState = useMachines((s) => (isLocal && machine ? s.states[machine]?.state : undefined));
  const [stats, setStats] = useState<Stats | null>(null);
  const [details, setDetails] = useState<Details | null>(null);
  const [phone, setPhone] = useState<PhoneDetails | null>(null);
  useEffect(() => {
    setStats(null);
    setDetails(null);
    setPhone(null);
    let live = true;
    const conn = () => links.service(machine)?.conn;
    if (isLocal) {
      const read = () => { readPhoneDetails(machine, conn()).then((p) => live && setPhone(p)).catch(() => {}); };
      read();
      const fast = setInterval(read, 5000);
      return () => { live = false; clearInterval(fast); };
    }
    const tick = () => { const c = conn(); if (c) readStats(c).then((s) => live && setStats(s)).catch(() => {}); };
    const read = () => { const c = conn(); if (c) readDetails(c).then((d) => live && d && setDetails(d)).catch(() => {}); };
    tick(); read();
    const fast = setInterval(tick, 5000), slow = setInterval(read, 20000);
    return () => { live = false; clearInterval(fast); clearInterval(slow); };
  }, [machine, isLocal, localState]);

  const d = details;
  const gpuName = (i: number) => (d?.gpus[i]?.name ? gpuShort(d.gpus[i].name) : `GPU ${i + 1}`);
  const memUsed = usedOf(d?.memory.total, d?.memory.available);

  const phoneMemUsed = usedOf(phone?.memory.total, phone?.memory.available);
  const phoneMemPct = pctOf(phoneMemUsed, phone?.memory.total);
  const phoneStorageUsed = usedOf(phone?.storage.total, phone?.storage.available);
  const phoneStoragePct = pctOf(phoneStorageUsed, phone?.storage.total);

  const rings: RingItem[] = isLocal
    ? (phone ? [
      ...(ok(phone.cpu.percent) ? [{ label: "CPU", value: phone.cpu.percent }] : []),
      ...(phone.memory.total ? [{ label: "RAM", value: phoneMemPct }] : []),
      ...(phone.storage.total ? [{ label: "Storage", value: phoneStoragePct }] : []),
      ...(ok(phone.battery.level) ? [{ label: "Battery", value: phone.battery.level, remaining: true }] : []),
    ] : [])
    : (stats ? [
      { label: "CPU", value: stats.cpu },
      { label: "RAM", value: stats.memory },
      ...stats.gpus.map((g, i) => ({ label: gpuName(i), value: g.load })),
    ] : []);

  const line1 = isLocal
    ? [phone?.os, upFor(phone?.uptime ?? null)].filter(Boolean).join(" · ")
    : [d?.os || stats?.system, upFor(d?.uptime ?? null)].filter(Boolean).join(" · ");
  const line2 = isLocal
    ? [phone?.device, phone?.hc.version && `hc ${phone.hc.version}`].filter(Boolean).join(" · ")
    : [d?.ip, d?.hc && `hc ${d.hc}`].filter(Boolean).join(" · ");

  const hcNote = phone ? (phone.hc.connected ? "hc running" : phone.hc.state === "connecting" ? "hc starting" : "hc stopped") : "";
  const toolsNote = phone ? (phone.tools.version ? `tools ${phone.tools.version}` : phone.tools.unpacked ? "tools unpacked" : "tools not unpacked") : "";
  const harnessesNote = phone
    ? (phone.harnesses.length
      ? phone.harnesses.map((h) => (h.version ? `${h.name} ${h.version}` : h.name)).join(" · ")
      : phone.tools.unpacked ? "No harnesses installed" : "")
    : "";

  return (
    <ScrollView
      style={[styles.sheet, pane ? styles.inPaneSheet : styles.fullSheet, { backgroundColor: t.c.raised }]}
      contentContainerStyle={{ paddingBottom: 24 }}
      onScroll={reportScroll ? (e) => reportScroll(e.nativeEvent.contentOffset.y) : undefined}
      scrollEventThrottle={reportScroll ? 16 : undefined}
      accessibilityLabel="Machine card"
    >
      <View style={[styles.card, { backgroundColor: t.c.surface, borderColor: t.c.border }]}>
        <View style={styles.hd}>
          <View style={[styles.disc, { backgroundColor: t.c.hover }, t.eink && { backgroundColor: t.c.background, borderWidth: 1, borderColor: t.c.border }]}><Icon name={isLocal ? "smartphone" : "server"} size={16} /></View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={{ color: t.c.foreground, fontSize: 16, fontWeight: "600" }} numberOfLines={1}>{m?.name}</Text>
            <Text style={{ color: t.c.idle, fontSize: 12 }} numberOfLines={1}>{line1 || "…"}</Text>
            {line2 ? <Text style={{ color: t.c.dim, fontSize: 12 }} numberOfLines={1}>{line2}</Text> : null}
          </View>
        </View>
        <View style={styles.rings}>
          {rings.map((r, i) => <Ring key={`${r.label}-${i}`} label={r.label} value={r.value} remaining={r.remaining} />)}
        </View>
        {isLocal && phone && (
          <>
            {(phone.cpu.model || phone.cpu.cores || phone.cpu.load) ? (
              <Section icon="cpu" title={phone.cpu.model || "CPU"}>
                <Note text={[phone.cpu.cores && `${phone.cpu.cores} cores`, phone.cpu.load && `load ${phone.cpu.load.map((x) => (ok(x) ? x.toFixed(2) : "–")).join(" ")}`].filter(Boolean).join(" · ")} />
              </Section>
            ) : null}
            {phone.memory.total ? (
              <Section icon="ram" title="Memory">
                <Bar label="Used" fill={phoneMemPct} value={`${gb(phoneMemUsed)} / ${gb(phone.memory.total)}`} />
              </Section>
            ) : null}
            {phone.storage.total ? (
              <Section icon="usage" title="Storage" a11y="storage">
                <Bar label="Used" fill={phoneStoragePct} value={`${gb(phoneStorageUsed)} / ${gb(phone.storage.total)}`} />
              </Section>
            ) : null}
            {ok(phone.battery.level) ? (
              <Section icon="zap" title="Battery">
                <Bar label="Level" fill={phone.battery.level} remaining value={phone.battery.charging ? `${Math.round(phone.battery.level)}% · charging` : `${Math.round(phone.battery.level)}%`} />
              </Section>
            ) : null}
            <Section icon="terminal" title="harns">
              <Note text={[hcNote, toolsNote].filter(Boolean).join(" · ")} />
              {harnessesNote ? <Note text={harnessesNote} /> : null}
            </Section>
          </>
        )}
        {!isLocal && d && (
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
        {!isLocal && !d && stats?.disks.map((k) => (
          <Section key={k.mount} icon="usage" title={`Disk ${k.mount}`} a11y={`disk ${k.mount}`}>
            <Bar label="Used" fill={(100 * k.used) / k.size} value={`${gb(k.used)} / ${gb(k.size)}`} />
          </Section>
        ))}
      </View>
    </ScrollView>
  );
}

function Ring({ label, value, remaining }: { label: string; value: number | null; remaining?: boolean }) {
  const t = useTheme();
  const r = 24, c = 2 * Math.PI * r, share = Math.max(0, Math.min(1, (value ?? 0) / 100));
  const stroke = remaining && value != null ? remainingColor(t.c, value) : rangeColor(t.c, share);
  return (
    <View style={styles.ring} accessibilityLabel={`${label} ${value == null ? "unknown" : Math.round(value) + "%"}`}>
      <Svg width={54} height={54} viewBox="0 0 60 60" style={{ transform: [{ rotate: "-90deg" }] }}>
        <Circle cx={30} cy={30} r={r} stroke={t.eink ? t.c.lineSoft : t.c.border} strokeWidth={5} fill="none" />
        <Circle cx={30} cy={30} r={r} stroke={stroke} strokeWidth={5} fill="none" strokeLinecap="round" strokeDasharray={`${c}`} strokeDashoffset={c * (1 - share)} />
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
function Bar({ label, fill, value, warn = 80, crit = 95, remaining }: { label: string; fill: number | null; value: string; warn?: number; crit?: number; remaining?: boolean }) {
  const t = useTheme();
  const color = !ok(fill) ? t.c.dim
    : remaining ? (fill <= 15 ? t.c.blocked : fill <= 30 ? t.c.working : t.c.accent)
    : (fill >= crit ? t.c.blocked : fill >= warn ? t.c.working : t.c.accent);
  return (
    <View style={styles.bar}>
      <Text style={[styles.barLabel, { color: t.c.dim }]}>{label}</Text>
      <View style={[styles.track, { backgroundColor: t.c.border }, stillTrack(t)]}>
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
  fullSheet: { flex: 1 },
  inPaneSheet: { flexGrow: 0, flexShrink: 1, paddingTop: 6, paddingBottom: 0 },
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
});
