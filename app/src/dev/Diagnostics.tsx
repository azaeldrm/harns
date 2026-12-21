import Constants from "expo-constants";
import { useState } from "react";
import { traced } from "./trace";
import { Pressable, ScrollView, StyleSheet } from "react-native";
import { Text, TextInput } from "@/ui/Text";
import { HarnsSsh } from "harns-ssh";
import { DEV_ENDPOINTS, DEV_MACHINES, EMULATOR_HOST, endpointFor } from "./endpoints";
import { base64ToText } from "@/services/base64";
import { background } from "@/services/background";

/** Debug-only facts and actions the cloud flows drive and read from the screen (never in a release build). */
export default function Diagnostics() {
  const [lines, setLines] = useState<string[]>([]);
  const [password, setPassword] = useState("");
  const [keyParts, setKeyParts] = useState<string[]>([]);
  const [trace, setTrace] = useState<string[]>([]);
  const [needle, setNeedle] = useState("");
  const log = (s: string) => setLines((l) => [...l, s]);
  /** Runs `fn`, retrying twice when the machine was unreachable (the cloud emulator's tunnel drops a connection now and then). */
  const run = (label: string, fn: () => Promise<string>) => () => background((async () => {
    for (let attempt = 1; ; attempt++) {
      try { log(`${label}: ${await fn()}`); return; } catch (e) {
        const code = (e as { code?: string }).code ?? "";
        if (code === "unreachable" && attempt < 3) { log(`${label}: retrying (${(e as Error).message})`); await new Promise((r) => setTimeout(r, 1500)); continue; }
        log(`${label}: error ${code} ${(e as Error).message}`); return;
      }
    }
  })());

  /** Runs `command` over a fresh link and returns what it printed. */
  const exec = async (name: string, user: string, command: string) => {
    const ep = endpointFor(name);
    const hk = await HarnsSsh.probeHostKey(ep.host, ep.port);
    const id = `diag-${Date.now()}`;
    let out = "";
    await new Promise<void>((resolve, reject) => {
      const d = HarnsSsh.addListener("onData", (e) => { if (e.id === id) out += base64ToText(e.data); });
      const c = HarnsSsh.addListener("onClosed", (e) => { if (e.id === id) { d.remove(); c.remove(); resolve(); } });
      HarnsSsh.openLink(id, ep.host, ep.port, user, hk.alg, hk.key, command).catch((err) => { d.remove(); c.remove(); reject(err); });
    });
    return out.trim();
  };

  const devMachine = DEV_MACHINES[0] ?? "";
  const devUser = (process.env.EXPO_PUBLIC_HARNS_DEV_USER ?? "").trim();
  const rows: [string, string][] = [
    ["app", `${Constants.expoConfig?.name} ${Constants.expoConfig?.version}`],
    ["dev endpoints", Object.entries(DEV_ENDPOINTS).map(([n, p]) => `${n}=${EMULATOR_HOST}:${p}`).join(" ")],
  ];
  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.body} accessibilityLabel="Diagnostics">
      {rows.map(([k, v]) => <Text key={k} style={styles.row} selectable>{`${k}: ${v}`}</Text>)}
      <Btn label="Show public key" onPress={run("public key", async () => { const k = (await HarnsSsh.ensureKey("harns-debug")).publicKey; setKeyParts(k.split(" ")[1]?.match(/.{1,16}/g) ?? []); return k; })} />
      {/* The key's body again in short pieces: a flow reads these, as long labels come back truncated in snapshots. */}
      {keyParts.map((p, i) => <Text key={i} accessibilityLabel={`key part ${i + 1} ${p}`} style={styles.part}>{`key part ${i + 1} ${p}`}</Text>)}
      {devMachine && devUser ? (
        <Btn label="Link dev machine" onPress={run(`${devMachine} hc`, () => exec(devMachine, devUser, "~/.local/bin/hc --version"))} />
      ) : null}
      <TextInput testID="field-test-password" accessibilityLabel="Test password" value={password} onChangeText={setPassword} secureTextEntry style={styles.input} placeholder="Test password" placeholderTextColor="#575d62" />
      <Btn label="Bootstrap test container" onPress={run("bootstrap", async () => {
        const ep = endpointFor("harns-test");
        const hk = await HarnsSsh.probeHostKey(ep.host, ep.port);
        await HarnsSsh.bootstrap(ep.host, ep.port, "harnstest", password, hk.alg, hk.key, "harns-debug");
        setPassword("");
        return `ok; key login says ${await exec("harns-test", "harnstest", "echo key-ok")}`;
      })} />
      <TextInput testID="field-scan-text" accessibilityLabel="Scan text" value={needle} onChangeText={setNeedle} style={styles.input} placeholder="Scan text" placeholderTextColor="#575d62" />
      <Btn label="Scan app data" onPress={run("files containing it", async () => String(await HarnsSsh.debugScanDataDir(needle)))} />
      <Btn label="Show trace" onPress={() => setTrace(traced())} />
      {trace.map((l, i) => <Text key={`t${i}`} style={styles.part}>{`trace ${l}`}</Text>)}
      {lines.map((l, i) => <Text key={i} style={styles.row} selectable accessibilityLabel={`result ${i}`}>{l}</Text>)}
    </ScrollView>
  );
}

function Btn({ label, onPress }: { label: string; onPress: () => void }) {
  return <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={styles.btn}><Text style={styles.btnText}>{label}</Text></Pressable>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#080a0b" },
  body: { padding: 20, paddingTop: 48, gap: 10 },
  row: { color: "#dededb", fontFamily: "monospace", fontSize: 11 },
  part: { color: "#575d62", fontFamily: "monospace", fontSize: 9 },
  btn: { backgroundColor: "#131619", borderColor: "#25282b", borderWidth: 1, borderRadius: 10, padding: 12 },
  btnText: { color: "#dededb", fontSize: 14 },
  input: { borderColor: "#25282b", borderWidth: 1, borderRadius: 10, padding: 10, color: "#dededb" },
});
