import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Text, TextInput } from "@/ui/Text";
import { loginShell } from "@/services/launch";
import { links } from "@/services/links";
import { useLink } from "@/services/use-link";
import { PROGRAMS_PROBE, STARTABLE, folderOptions, installedPrograms, programName, spaceFor, startAgent, type Startable } from "@/services/new-agent";
import { useMachines, useTerminals } from "@/stores";
import { Chip, Sheet } from "@/ui/components";
import { Icon } from "@/ui/Icon";
import { Logo } from "@/ui/motion/Logo";
import { Orb } from "@/ui/motion/Orb";
import { ProgramLogo } from "@/ui/ProgramLogo";
import { useTheme } from "@/ui/theme";

const decode = (b64?: string) => { try { return b64 ? atob(b64) : ""; } catch { return ""; } };

/** New agent (desktop Home): what it should do, then where (machine, folder) and with what; it starts there. */
export function NewAgentScreen() {
  const t = useTheme();
  const params = useLocalSearchParams<{ machine?: string }>();
  const machines = useMachines((s) => s.machines);
  const states = useMachines((s) => s.states);
  const byMachine = useTerminals((s) => s.byMachine);
  const [text, setText] = useState("");
  const [machine, setMachine] = useState(params.machine ?? machines.find((m) => states[m.id]?.state === "connected")?.id ?? machines[0]?.id);
  const [folder, setFolder] = useState<string | null>(null);
  const [program, setProgram] = useState<Startable>("claude-code");
  const [installed, setInstalled] = useState<Set<Startable> | null>(null);
  const [picker, setPicker] = useState<"machine" | "folder" | "agent" | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const terms = useMemo(() => Object.values(byMachine[machine ?? ""]?.terminals ?? {}), [byMachine, machine]);
  const folders = useMemo(() => folderOptions(terms), [terms]);

  const probeConn = useLink(machine);
  useEffect(() => {
    setInstalled(null); setFolder(null);
    const conn = probeConn;
    conn?.call("machine.exec", { argv: ["sh", "-c", loginShell(PROGRAMS_PROBE)], timeout: 10 }).then((r: any) => setInstalled(installedPrograms(decode(r?.stdout)))).catch(() => setInstalled(new Set()));
  }, [machine, probeConn]);

  const m = machines.find((x) => x.id === machine);
  const ready = Boolean(text.trim() && m && folder && (!installed || installed.has(program)));
  const start = async () => {
    const conn = machine ? links.service(machine)?.conn : undefined;
    if (!conn || !folder) return;
    setBusy(true); setError(null);
    try {
      const address = await startAgent(conn, { program, cwd: folder, message: text, space: spaceFor(terms) });
      router.replace({ pathname: "/agent/[machine]/[address]", params: { machine: machine!, address } });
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
    </Pressable>
  );

  return (
    <View style={[styles.screen, { backgroundColor: t.c.background }]} accessibilityLabel="New agent">
      <View style={styles.bar}>
        <Pressable accessibilityLabel="Back" onPress={() => router.back()} style={styles.ib}><View style={{ transform: [{ rotate: "180deg" }] }}><Icon name="chevron-right" size={22} /></View></Pressable>
        <Text style={{ color: t.c.foreground, fontSize: 17, fontWeight: "600" }}>New agent</Text>
      </View>
      <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
        {t.name === "mono" ? <Orb state="shaping" size={76} /> : <Logo size={64} />}
        <Text style={[styles.h, { color: t.c.foreground, fontWeight: "600" }]}>What should it work on?</Text>
        <View style={[styles.box, { borderColor: t.c.border, backgroundColor: t.c.surface }]}>
          <TextInput testID="field-task" accessibilityLabel="Task" value={text} onChangeText={setText} multiline placeholder="Describe the task…" placeholderTextColor={t.c.dim}
            style={[styles.input, { color: t.c.foreground, fontFamily: t.font.ui }]} />
          <View style={styles.pick} testID="new-agent-pick">
            <View style={styles.chips}>
              <Chip icon="server" label={m?.name ?? "Machine"} a11y="Choose machine" onPress={() => setPicker("machine")} />
              <Chip icon="folder" label={folder ? folder.split("/").pop() || folder : "Folder"} a11y="Choose folder" onPress={() => setPicker("folder")} />
              <Chip label={programName(program)} a11y="Choose agent" onPress={() => setPicker("agent")} />
            </View>
            <Pressable testID="new-agent-send" accessibilityLabel="Start" disabled={!ready || busy} onPress={() => void start()}
              style={[styles.send, { backgroundColor: ready ? t.c.accent : t.c.hover }]}>
              {busy ? <ActivityIndicator color={t.c.onAccent} /> : <Icon name="arrow-up" size={20} color={ready ? t.c.onAccent : t.c.idle} />}
            </Pressable>
          </View>
        </View>
        {error ? <Text style={{ color: t.c.blocked, fontSize: 13 }}>{error}</Text> : null}
      </ScrollView>
      <Sheet open={picker === "machine"} onClose={() => setPicker(null)} label="Machines">
        <Text style={[styles.sheetH, { color: t.c.idle }]}>Start on</Text>
        {machines.map((x) => row(x.id, x.name, () => { setMachine(x.id); setPicker("folder"); }, { icon: "server", disabled: states[x.id]?.state !== "connected", right: states[x.id]?.state === "connected" ? "" : "Offline", on: x.id === machine }))}
      </Sheet>
      <Sheet open={picker === "folder"} onClose={() => setPicker(null)} label="Folders">
        <Text style={[styles.sheetH, { color: t.c.idle }]}>Folder on {m?.name}</Text>
        {folders.map((f) => row(f, f, () => { setFolder(f); setPicker(null); }, { on: f === folder }))}
      </Sheet>
      <Sheet open={picker === "agent"} onClose={() => setPicker(null)} label="Agents">
        <Text style={[styles.sheetH, { color: t.c.idle }]}>Agent</Text>
        {STARTABLE.map((p) => row(p, programName(p), () => { setProgram(p); setPicker(null); }, { logo: p, disabled: installed != null && !installed.has(p), right: installed != null && !installed.has(p) ? "not installed" : "", on: p === program }))}
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, paddingTop: 34 },
  bar: { height: 56, flexDirection: "row", alignItems: "center", gap: 6 },
  ib: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  body: { alignItems: "center", gap: 18, padding: 20, paddingTop: 40 },
  h: { fontSize: 22, letterSpacing: -0.2 },
  box: { alignSelf: "stretch", borderWidth: 1, borderRadius: 18, padding: 14, paddingBottom: 10 },
  input: { minHeight: 66, maxHeight: 180, fontSize: 15, lineHeight: 22, textAlignVertical: "top" },
  pick: { flexDirection: "row", alignItems: "flex-end", gap: 8, marginTop: 8 },
  chips: { flex: 1, flexDirection: "row", flexWrap: "wrap", gap: 6 },
  send: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  sheetH: { fontSize: 12, marginHorizontal: 20, marginBottom: 6 },
  pickRow: { flexDirection: "row", alignItems: "center", gap: 14, height: 50, paddingHorizontal: 20 },
});
