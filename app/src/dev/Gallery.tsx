import { useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { Chip, ContextBar, PictureCard, Segmented, Toggle } from "@/ui/components";
import { Composer } from "@/ui/Composer";
import { Icon } from "@/ui/Icon";
import { ICONS, type IconName } from "@/ui/icons.generated";
import { Logo } from "@/ui/motion/Logo";
import { Orb } from "@/ui/motion/Orb";
import type { OrbState } from "@/ui/motion/orb-model";
import { Scene } from "@/ui/motion/Scene";
import { SCENES, SCENE_NAMES } from "@/ui/motion/scene-art";
import { Spinner } from "@/ui/motion/Spinner";
import { ProgramLogo } from "@/ui/ProgramLogo";
import { useSettings } from "@/stores";
import { useTheme } from "@/ui/theme";
import { SubTreeLines, TreeLine } from "@/ui/TreeLines";

const STATES: OrbState[] = ["working", "searching", "solving", "connecting", "weaving", "listening", "breathing", "shaping"];

/** Debug-only design-system gallery: what the cloud flow photographs in each theme (`/dev/gallery`, `/dev/gallery?load=1`). */
export default function Gallery({ load }: { load?: boolean }) {
  const t = useTheme();
  const settings = useSettings();
  const [view, setView] = useState<"chat" | "terminal">("chat");
  const [on, setOn] = useState(true);
  const [text, setText] = useState("Make the line follow the accent");
  const h = (s: string) => <Text style={[styles.h, { color: t.c.idle, fontFamily: t.font.uiMedium }]}>{s}</Text>;
  if (load) {
    return (
      <View style={[styles.grid, { backgroundColor: t.c.background }]} accessibilityLabel="Orb load test">
        {Array.from({ length: 30 }, (_, i) => <Orb key={i} state={STATES[i % 5]} size={44} />)}
      </View>
    );
  }
  return (
    <ScrollView style={{ backgroundColor: t.c.background }} contentContainerStyle={styles.body} accessibilityLabel="Gallery">
      <View style={styles.row}>
        <Logo size={40} />
        <Logo size={40} working />
        <Text style={[styles.title, { color: t.c.foreground, fontFamily: t.font.uiSemibold }]}>harns · {t.name}</Text>
      </View>
      {h("Colours")}
      <View style={styles.row}>
        {(["mono", "harns", "lively"] as const).map((n) => (
          <PictureCard key={n} selected={settings.colors === n} label={n} onPress={() => settings.update({ colors: n })} style={{ flex: 1 }}>
            <View style={{ height: 30, borderRadius: 8, backgroundColor: n === "mono" ? "#c4c8ca" : n === "harns" ? "#5ccfcb" : "#e9aa35" }} />
          </PictureCard>
        ))}
      </View>
      <View style={styles.swatches}>
        {(["background", "surface", "raised", "border", "idle", "foreground", "accent", "selected", "working", "blocked", "done"] as const).map((k) => (
          <View key={k} style={styles.swatch}><View style={[styles.sw, { backgroundColor: t.c[k], borderColor: t.c.border }]} /><Text style={{ color: t.c.idle, fontSize: 10 }}>{k}</Text></View>
        ))}
      </View>
      {h("Type")}
      <Text style={{ color: t.c.foreground, fontSize: 19, fontFamily: t.font.uiSemibold }}>harns — Screen title 19</Text>
      <Text style={{ color: t.c.foreground, fontSize: 14.5, fontFamily: t.font.ui }}>Explore-effort 0.10.0 — agent title 14.5</Text>
      <Text style={{ color: t.c.idle, fontSize: 12, fontFamily: t.font.ui }}>murmur · main · 17s · 528 tokens</Text>
      <Text style={{ color: t.c.foreground, fontSize: 12, fontFamily: t.font.mono }}>● Read(docs/STATE.md) ⎿ Read 214 lines</Text>
      {h("Components")}
      <View style={styles.row}>
        <Chip icon="folder" label="murmur" /><Chip icon="branch" label="main" /><Chip icon="git-pull-request" label="#41" tone="accent" /><Chip label="Needs you" tone="needs" />
      </View>
      <View style={styles.row}>
        <Segmented items={[{ key: "chat", icon: "message", label: "Chat" }, { key: "terminal", icon: "terminal", label: "Terminal" }]} value={view} onChange={setView} />
        <Toggle value={on} onChange={setOn} label="Animated background" />
        <ContextBar used={14} /><ContextBar used={62} width={110} height={4} /><ContextBar used={91} width={110} height={4} />
      </View>
      <View style={[styles.tree, { borderColor: t.c.border }]}>
        <View style={{ height: 64 }}><TreeLine x={32} elbowAt={20} down elbow reach={14} /><Text style={styles.treeText}>machine → agent</Text></View>
        <View style={{ height: 34, marginLeft: 46 }}><SubTreeLines marks={["├"]} /><Text style={[styles.treeText, { left: 50 }]}>sub-agent</Text></View>
        <View style={{ height: 34, marginLeft: 46 }}><SubTreeLines marks={["│", "└"]} /><Text style={[styles.treeText, { left: 73 }]}>its sub-agent</Text></View>
      </View>
      <Composer text={text} onChangeText={setText} onSend={() => {}} onAttach={() => {}} />
      {h("Programs")}
      <View style={styles.row}>{(["claude-code", "codex", "pi", "hermes", "opencode", "cursor"] as const).map((p) => <ProgramLogo key={p} program={p} size={22} />)}</View>
      {h("Orbs, spinner")}
      <View style={styles.row}>{STATES.map((s) => <View key={s} style={styles.orbCell}><Orb state={s} size={s === "shaping" ? 64 : 36} /><Text style={{ color: t.c.idle, fontSize: 10 }}>{s}</Text></View>)}<Spinner size={28} /></View>
      {h("Scenes")}
      <View style={styles.row}>{SCENES.map((k) => <View key={k} style={[styles.scene, { borderColor: t.c.border, backgroundColor: t.c.canvas }]}><Scene kind={k} lively /><Text style={{ color: t.c.foreground, fontSize: 11, position: "absolute", left: 6, bottom: 4 }}>{SCENE_NAMES[k]}</Text></View>)}</View>
      {h("Icons")}
      <View style={styles.icons}>{(Object.keys(ICONS) as IconName[]).map((n) => <Icon key={n} name={n} size={22} color={t.c.foreground} />)}</View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  body: { padding: 16, gap: 10, paddingBottom: 60 },
  title: { fontSize: 19 },
  h: { fontSize: 11, letterSpacing: 0.6, textTransform: "uppercase", marginTop: 10 },
  row: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10 },
  swatches: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  swatch: { alignItems: "center", gap: 3 },
  sw: { width: 34, height: 26, borderRadius: 6, borderWidth: 1 },
  tree: { borderWidth: 1, borderRadius: 14, paddingVertical: 6 },
  treeText: { position: "absolute", left: 60, top: 12, color: "#80868b", fontSize: 12 },
  orbCell: { alignItems: "center", gap: 4 },
  scene: { width: 104, height: 70, borderRadius: 8, borderWidth: 1, overflow: "hidden" },
  icons: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  grid: { flex: 1, flexDirection: "row", flexWrap: "wrap", gap: 12, padding: 16, paddingTop: 60 },
});
