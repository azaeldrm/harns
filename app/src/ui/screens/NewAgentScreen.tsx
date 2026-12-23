import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, StyleSheet, View } from "react-native";
import { Text } from "@/ui/Text";
import { folderName } from "@harns/core/model/paths.js";
import { Composer, GUTTER } from "@/ui/Composer";
import { openAgent } from "@/services/open-agent";
import { useTopInset } from "@/ui/insets";
import { loginShell } from "@/services/launch";
import { links } from "@/services/links";
import { useLink } from "@/services/use-link";
import { PROGRAMS_PROBE, STARTABLE, choosesFolder, folderOptions, installedPrograms, programName, spaceFor, startAgent, type Startable } from "@/services/new-agent";
import { useMachines, useTerminals } from "@/stores";
import { Chip, Sheet } from "@/ui/components";
import { Icon } from "@/ui/Icon";
import { Logo } from "@/ui/motion/Logo";
import { Orb } from "@/ui/motion/Orb";
import { ProgramLogo } from "@/ui/ProgramLogo";
import { useTheme } from "@/ui/theme";
import { ScrollView } from "@/ui/still";
import { base64ToText as decode } from "@/services/base64";
import { background } from "@/services/background";


/** New agent (desktop Home): what it should do, then where (machine, folder) and with what; it starts there. */
export function NewAgentScreen() {
  const t = useTheme();
  const top = useTopInset();
  const params = useLocalSearchParams<{ machine?: string; folder?: string }>();
  const machines = useMachines((s) => s.machines);
  const states = useMachines((s) => s.states);
  const byMachine = useTerminals((s) => s.byMachine);
  const [text, setText] = useState("");
  const [machine, setMachine] = useState(params.machine ?? machines.find((m) => states[m.id]?.state === "connected")?.id ?? machines[0]?.id);
  const [folder, setFolder] = useState<string | null>(params.folder ?? null);
  const [program, setProgram] = useState<Startable>("claude-code");
  const [installed, setInstalled] = useState<Set<Startable> | null>(null);
  const [picker, setPicker] = useState<"machine" | "folder" | "agent" | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const terms = useMemo(() => Object.values(byMachine[machine ?? ""]?.terminals ?? {}), [byMachine, machine]);
  const folders = useMemo(() => folderOptions(terms), [terms]);

  const probeConn = useLink(machine);
  useEffect(() => {
    let live = true; // another machine may be chosen before this one answers
    setInstalled(null);
    background(probeConn?.call("machine.exec", { argv: ["sh", "-c", loginShell(PROGRAMS_PROBE)], timeout: 10 })
      .then((r: any) => installedPrograms(decode(r?.stdout))).catch(() => new Set<Startable>()).then((found) => { if (live) setInstalled(found); }));
    return () => { live = false; };
  }, [machine, probeConn]);

  const m = machines.find((x) => x.id === machine);
  const onPhone = m?.local === true;
  useEffect(() => setProgram(onPhone ? "pi" : "claude-code"), [onPhone]); // the one agent the phone's tools come with
  // a program that works in its own folder (Hermes) is started in the home folder, and no folder is asked for
  const asksFolder = choosesFolder(program);
  const ready = Boolean(text.trim() && m && (folder || !asksFolder) && (!installed || installed.has(program)));
  const start = async () => {
    const conn = machine ? links.service(machine)?.conn : undefined;
    if (!conn || (asksFolder && !folder)) return;
    setBusy(true); setError(null);
    try {
      const address = await startAgent(conn, { program, cwd: asksFolder ? folder! : "~", message: text, space: spaceFor(terms) });
      openAgent(machine!, address, "replace");
    } catch (e) {
      setError((e as Error).message || "Couldn't start it.");
    } finally { setBusy(false); }
  };

  const row = (key: string, label: string, onPress: () => void, opts: { icon?: any; logo?: Startable; disabled?: boolean; right?: string; on?: boolean } = {}) => (
    <Pressable key={key} disabled={opts.disabled} onPress={onPress} accessibilityLabel={`pick ${label}`}
      style={[styles.pickRow, opts.on && { backgroundColor: t.c.selected }]}>
      {opts.logo ? <ProgramLogo program={opts.logo} size={20} /> : <Icon name={opts.icon ?? "folder"} size={20} />}
      <Text style={{ color: opts.disabled ? t.c.dim : t.c.foreground, fontSize: 15, flex: 1 }} numberOfLines={1}>{label}</Text>
      {opts.right ? <Text style={{ color: t.c.idle, fontSize: 12 }}>{opts.right}</Text> : null}
      {opts.on && t.eink ? <Icon name="check" size={16} /> : null}
    </Pressable>
  );

  // as a session's chat: the box at the bottom, the same Composer; where, and with what, as chips above it, so choosing
  // them never changes the box; the animated logo in the space above
  return (
    <KeyboardAvoidingView style={[styles.screen, { backgroundColor: t.c.background, paddingTop: top }]} behavior={Platform.OS === "android" ? "height" : "padding"} accessibilityLabel="New agent">
      <View style={styles.bar}>
        <Pressable accessibilityLabel="Back" onPress={() => router.back()} style={styles.ib}><View style={{ transform: [{ rotate: "180deg" }] }}><Icon name="chevron-right" size={22} /></View></Pressable>
        <Text style={{ color: t.c.foreground, fontSize: 17, fontWeight: "600" }}>New agent</Text>
      </View>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        {t.name === "mono" ? <Orb state="shaping" size={76} /> : <Logo size={72} working />}
        <Text style={[styles.h, { color: t.c.foreground, fontWeight: "600" }]}>What should it work on?</Text>
        {error ? <Text style={{ color: t.c.blocked, fontSize: 13, textAlign: "center" }}>{error}</Text> : null}
      </ScrollView>
      <View style={styles.chips} testID="new-agent-pick">
        <Chip icon="server" label={m?.name ?? "Machine"} a11y="Choose machine" onPress={() => setPicker("machine")} />
        {asksFolder && <Chip icon="folder" label={folder ? folderName(folder) || folder : "Folder"} a11y="Choose folder" onPress={() => setPicker("folder")} shrink />}
        <Chip label={programName(program)} a11y="Choose agent" onPress={() => setPicker("agent")} />
      </View>
      <Composer text={text} onChangeText={setText} onSend={() => background(start())} ready={ready} busy={busy} sendLabel="Start" inputLabel="Task" placeholder="Describe the task…" />
      <Sheet open={picker === "machine"} onClose={() => setPicker(null)} label="Machines">
        <Text style={[styles.sheetH, { color: t.c.idle }]}>Start on</Text>
        {machines.map((x) => row(x.id, x.name, () => { if (x.id !== machine) setFolder(null); setMachine(x.id); setPicker(asksFolder ? "folder" : null); }, { icon: "server", disabled: states[x.id]?.state !== "connected", right: states[x.id]?.state === "connected" ? "" : "Offline", on: x.id === machine }))}
      </Sheet>
      <Sheet open={picker === "folder"} onClose={() => setPicker(null)} label="Folders">
        <Text style={[styles.sheetH, { color: t.c.idle }]}>Folder on {m?.name}</Text>
        {folders.map((f) => row(f, f, () => { setFolder(f); setPicker(null); }, { on: f === folder }))}
      </Sheet>
      <Sheet open={picker === "agent"} onClose={() => setPicker(null)} label="Agents">
        <Text style={[styles.sheetH, { color: t.c.idle }]}>Agent</Text>
        {STARTABLE.map((p) => row(p, programName(p), () => { setProgram(p); setPicker(null); }, { logo: p, disabled: installed != null && !installed.has(p), right: installed != null && !installed.has(p) ? "not installed" : "", on: p === program }))}
      </Sheet>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  bar: { height: 56, flexDirection: "row", alignItems: "center", gap: 6 },
  ib: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  body: { flexGrow: 1, alignItems: "center", justifyContent: "center", gap: 18, padding: 20 },
  h: { fontSize: 22, letterSpacing: -0.2 },
  chips: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6, paddingHorizontal: GUTTER, paddingBottom: 8 },
  sheetH: { fontSize: 12, marginHorizontal: 20, marginBottom: 6 },
  pickRow: { flexDirection: "row", alignItems: "center", gap: 14, height: 50, paddingHorizontal: 20 },
});
