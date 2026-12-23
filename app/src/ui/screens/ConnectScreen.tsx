import { router } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Text, TextInput } from "@/ui/Text";
import { HarnsSsh } from "harns-ssh";
import { assumeTailnet, endpointFor } from "@/dev/endpoints";
import { connectWithAuthorizedKey, connectWithPassword } from "@/services/connect";
import { discover, type Found } from "@/services/discovery";
import { execOnce } from "@/services/ssh-exec";
import { sshErrorMessage } from "@/services/ssh-errors";
import { useMachines } from "@/stores";
import { Icon } from "@/ui/Icon";
import { Logo } from "@/ui/motion/Logo";
import { useTheme } from "@/ui/theme";
import { Busy, ScrollView } from "@/ui/still";
import { useTopInset } from "@/ui/insets";
import { useColumnPad } from "@/ui/useColumnPad";

/** First run and Add machine: name, user, password once; then the machines the first one knows, each with Add. */
export function ConnectScreen() {
  const t = useTheme();
  const top = useTopInset();
  const pad = useColumnPad(20);
  const all = useMachines((s) => s.machines);
  const machines = useMemo(() => all.filter((m) => !m.local), [all]);
  const add = useMachines((s) => s.add);
  const [name, setName] = useState("");
  const [user, setUser] = useState(machines[0]?.user ?? "");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [found, setFound] = useState<Found[]>([]);
  const tailnet = assumeTailnet() || HarnsSsh.isTailscaleUp?.() === true;

  useEffect(() => {
    const first = machines[0];
    if (!first) return;
    const ep = endpointFor(first.name);
    const target = { ...ep, user: first.user, hostKey: first.hostKey };
    Promise.all([execOnce(HarnsSsh, target, "tailscale status --json 2>/dev/null"), execOnce(HarnsSsh, target, "cat ~/.ssh/config 2>/dev/null")])
      .then(([status, config]) => setFound(discover(status, config, machines.map((m) => m.name))))
      .catch(() => setFound([]));
  }, [machines]);

  const submit = async (withKeyOnly = false) => {
    setBusy(true); setError(null);
    try {
      const m = withKeyOnly ? await connectWithAuthorizedKey(HarnsSsh, name.trim(), user.trim()) : await connectWithPassword(HarnsSsh, name.trim(), user.trim(), password);
      setPassword("");
      add(m);
      router.replace("/");
    } catch (e) {
      setError(sshErrorMessage(e, name.trim()).message);
    } finally {
      setBusy(false);
    }
  };

  const off = busy || !name || !user || !password;
  const field = (label: string, value: string, set: (s: string) => void, secure = false) => (
    <TextInput testID={`field-${label.toLowerCase()}`} accessibilityLabel={label} placeholder={label} placeholderTextColor={t.c.dim} value={value} onChangeText={set}
      secureTextEntry={secure} autoCapitalize="none" autoCorrect={false}
      style={[styles.input, { color: t.c.foreground, borderColor: t.c.border, backgroundColor: t.c.surface, fontFamily: t.font.ui }]} />
  );

  return (
    <View style={{ flex: 1, backgroundColor: t.c.background, paddingTop: top }}>
    <ScrollView style={{ backgroundColor: t.c.background }} contentContainerStyle={[styles.body, { paddingHorizontal: pad }]} keyboardShouldPersistTaps="handled" accessibilityLabel="Connect">
      <Logo size={52} />
      <Text style={[styles.h, { color: t.c.foreground, fontWeight: "600" }]}>{machines.length ? "Add a machine" : "Your machines"}</Text>
      <Text style={[styles.p, { color: t.c.idle, fontFamily: t.font.ui }]}>harns reaches each machine's hc over SSH, across your tailnet. Your password is used once, to add harns's own key.</Text>
      <View style={styles.net}>
        <View style={[styles.dot, { backgroundColor: tailnet ? t.c.done : t.c.blocked }]} />
        <Text style={{ color: t.c.idle, fontSize: 12.5 }}>{tailnet ? "Tailscale is on" : "Tailscale is off: turn it on to reach your machines"}</Text>
      </View>
      {field("Machine", name, setName)}
      {field("User", user, setUser)}
      {field("Password", password, setPassword, true)}
      {error && <Text accessibilityLabel="Connect error" style={{ color: t.c.blocked, fontSize: 13 }}>{error}</Text>}
      <Pressable accessibilityRole="button" accessibilityLabel="Connect this machine" disabled={off} onPress={() => submit(false)}
        style={[styles.btn, { backgroundColor: t.c.accent, opacity: !t.eink && off ? 0.5 : 1 }, t.eink && off && styles.off]}>
        {busy ? <Busy color={t.eink ? t.c.dim : t.c.onAccent} /> : <Text style={{ color: t.eink && off ? t.c.dim : t.c.onAccent, fontSize: 15, fontWeight: "600" }}>Connect</Text>}
      </Pressable>
      {(__DEV__ || process.env.EXPO_PUBLIC_HARNS_DEV === "1") && (
        <Pressable accessibilityRole="button" accessibilityLabel="Link with this app's key" disabled={busy || !name || !user} onPress={() => submit(true)} style={[styles.btn, styles.ghost, { borderColor: t.c.border }]}>
          <Text style={{ color: t.c.foreground, fontSize: 14 }}>Link with this app's key (debug)</Text>
        </Pressable>
      )}
      {found.length > 0 && (
        <View style={[styles.found, { borderColor: t.c.border, backgroundColor: t.c.surface }]}>
          <Text style={[styles.foundH, { color: t.c.idle }]}>Found through {machines[0]?.name}</Text>
          {found.map((f) => (
            <Pressable key={f.name} onPress={() => setName(f.name)} accessibilityLabel={`Add ${f.name}`} style={[styles.row, { borderTopColor: t.c.lineSoft }]}>
              <Icon name="server" size={18} />
              <Text style={{ color: f.online ? t.c.foreground : t.c.dim, flex: 1, fontSize: 14.5 }}>{f.name}</Text>
              <Text style={{ color: t.c.idle, fontSize: 12 }}>{f.online ? "Add" : "Offline"}</Text>
            </Pressable>
          ))}
        </View>
      )}
    </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  body: { paddingTop: 26, paddingBottom: 20, gap: 12 },
  h: { fontSize: 24, letterSpacing: -0.2, marginTop: 6 },
  p: { fontSize: 14, lineHeight: 20 },
  net: { flexDirection: "row", alignItems: "center", gap: 8 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  input: { height: 48, borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, fontSize: 15 },
  btn: { height: 50, borderRadius: 25, alignItems: "center", justifyContent: "center", marginTop: 4 },
  ghost: { backgroundColor: "transparent", borderWidth: 1 },
  // E Ink's disabled button: a dashed outline and gray words, not a faded fill
  off: { backgroundColor: "transparent", borderWidth: 1, borderStyle: "dashed" },
  found: { borderWidth: 1, borderRadius: 16, overflow: "hidden", marginTop: 6 },
  foundH: { fontSize: 12, padding: 12, paddingBottom: 6 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, padding: 12, borderTopWidth: 1 },
});
