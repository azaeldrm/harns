import { router, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FlatList, KeyboardAvoidingView, Platform, Pressable, StyleSheet, View } from "react-native";
import { Text } from "@/ui/Text";
import { agentView } from "@harns/core/model/agents.js";
import { keyRows } from "@harns/core/model/chat/transcript.js";
import { useLink } from "@/services/use-link";
import { send } from "@/services/send";
import { useAgentSession } from "@/services/use-agent-session";
import { mmkvBacking } from "@/storage/mmkv";
import { Kept } from "@/storage/kept";
import { useMachines, useSettings } from "@/stores";
import { QuestionCard } from "@/ui/chat/QuestionCard";
import { activityLine, composeAction, restoreAfterFailure } from "@/ui/chat/compose";
import { ChatMachine, Row } from "@/ui/chat/rows";
import { SessionRow } from "@/ui/chat/SessionRow";
import { Chip, Segmented } from "@/ui/components";
import { Composer } from "@/ui/Composer";
import { useAttachments, type Attachment } from "@/stores/attachments";
import { Icon } from "@/ui/Icon";
import { Scene } from "@/ui/motion/Scene";
import { Spinner } from "@/ui/motion/Spinner";
import { useTheme } from "@/ui/theme";
import { TerminalPane } from "@/ui/terminal/TerminalPane";
import { useViewMode } from "@/ui/terminal/useViewMode";
import { useTopInset } from "@/ui/insets";

const drafts = new Kept<string>("drafts", 200, mmkvBacking());
const views = new Kept<"chat" | "terminal">("session.views", 200, mmkvBacking());

/** One agent: its chat (read from its session log) or its live terminal, one tap apart. */
const NONE: Attachment[] = [];

export function AgentScreen() {
  const t = useTheme();
  const top = useTopInset();
  const { machine, address } = useLocalSearchParams<{ machine: string; address: string }>();
  const m = useMachines((s) => s.machines.find((x) => x.id === machine));
  const settings = useSettings();
  const { term, program, key, view, readable } = useAgentSession(machine, address);
  const linkConn = useLink(machine);
  const [mode, switchTo] = useViewMode(`${machine}/${address}`, readable, settings, views);
  const [text, setText] = useState(() => drafts.get(`${machine}/${address}`) ?? "");
  const [error, setError] = useState<string | null>(null);
  // what's in the composer now, for a send that finishes after more was typed
  const textRef = useRef(text);
  textRef.current = text;
  const rows = useMemo(() => keyRows((view?.messages ?? []).map((r: any) => ({ ...r }))), [view?.messages]);
  const data = useMemo(() => [...rows].reverse(), [rows]);
  const onFile = useCallback((path: string) => router.push({ pathname: "/files", params: { machine, address, path } }), [machine, address]);
  const sessionKey = `${machine}/${address}`;
  const attachments = useAttachments((s) => s.bySession[sessionKey]) ?? NONE;
  const pasted = useAttachments((s) => s.paste[sessionKey]);
  useEffect(() => {
    if (!pasted) return;
    setText((cur) => { const next = cur ? `${cur} ${pasted}` : pasted; drafts.set(sessionKey, next); return next; });
    useAttachments.getState().takePaste(sessionKey);
  }, [pasted, sessionKey]);
  if (!term || !m) return (
    // an agent that ended (or a notification for one that's gone): say so, with the way back
    <View style={[styles.screen, { backgroundColor: t.c.background, paddingTop: top }]} accessibilityLabel="Agent">
      <View style={[styles.header, { borderBottomColor: t.c.lineSoft }]}>
        <Pressable accessibilityLabel="Back" onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))} style={styles.ib}><View style={{ transform: [{ rotate: "180deg" }] }}><Icon name="chevron-right" size={22} /></View></Pressable>
      </View>
      <Text style={{ color: t.c.idle, padding: 24, fontFamily: t.font.ui }}>This agent is gone.</Text>
    </View>
  );
  const v = agentView(term);
  const state = v.state;
  const conn = linkConn;
  const onText = (s: string) => { setText(s); drafts.set(`${machine}/${address}`, s || null); };
  const submit = async () => {
    if (composeAction(state, text, attachments.length) === "interrupt") { await conn?.call("terminal.interrupt", { terminal: address }, 30_000).catch(() => {}); return; }
    const landed = attachments.filter((a) => a.path).map((a) => a.path!);
    if (!conn || (!text.trim() && !landed.length)) return;
    if (attachments.some((a) => a.uploading)) { setError("Still sending a file: one moment."); return; }
    const sending = text;
    setText(""); setError(null);
    try {
      await send(conn, { program, terminal: address, status: state, text: sending, imagePaths: landed, sessionPath: view?.path });
      drafts.set(`${machine}/${address}`, textRef.current || null); // keep anything typed while it was sending
      useAttachments.getState().clear(sessionKey);
    } catch (e) {
      // never lose what was typed: what was sent comes back, ahead of anything typed since
      setText((cur) => { const next = restoreAfterFailure(cur, sending); drafts.set(`${machine}/${address}`, next); return next; });
      setError((e as { code?: string }).code === "blocked" ? "It's waiting on a question: answer it first." : "Couldn't send. Your message is still here.");
    }
  };

  return (
    <KeyboardAvoidingView style={[styles.screen, { backgroundColor: t.c.background, paddingTop: top }]} behavior={Platform.OS === "android" ? "height" : "padding"} accessibilityLabel="Agent">
      <View style={[styles.header, { borderBottomColor: t.c.lineSoft }]}>
        <Pressable accessibilityLabel="Back" onPress={() => router.back()} style={styles.ib}><View style={{ transform: [{ rotate: "180deg" }] }}><Icon name="chevron-right" size={22} /></View></Pressable>
        <View style={{ flex: 1 }}>
          <Text numberOfLines={1} style={{ color: t.c.foreground, fontSize: 15, fontWeight: "600" }}>{v.title}</Text>
          <Text numberOfLines={1} style={{ color: t.c.idle, fontSize: 11.5 }}>{m.name}</Text>
        </View>
        <Pressable accessibilityLabel="Files" onPress={() => router.push({ pathname: "/files", params: { machine, address } })} style={styles.ib}><Icon name="files" size={20} /></Pressable>
      </View>
      <View style={[styles.chips, { borderBottomColor: t.c.lineSoft }]}>
        <Chip icon="folder" label={v.folder} />
        {state === "blocked" && <Chip label="Needs you" tone="needs" />}
        <View style={{ flex: 1 }} />
        {/* chat or terminal, at the row's end: the header keeps only the title, its machine and Files */}
        {readable && <Segmented items={[{ key: "chat", icon: "message", label: "Chat" }, { key: "terminal", icon: "terminal", label: "Terminal" }]} value={mode} onChange={switchTo} />}
      </View>
      {mode === "terminal" ? (
        <TerminalPane machine={machine} address={address} />
      ) : (
        <View style={[styles.chat, { backgroundColor: t.c.canvas }]}>
          {settings.animatedBackground && <Scene kind={settings.scene} lively={rows.length === 0} />}
          <ChatMachine.Provider value={machine}>
          <FlatList
            data={data}
            inverted
            keyExtractor={(r: any) => r.key}
            renderItem={({ item }) => <Row row={item} onFile={onFile} />}
            // rows are memoised by their key (which digests their content); render in small batches, keep a short window
            initialNumToRender={10}
            maxToRenderPerBatch={6}
            windowSize={9}
            removeClippedSubviews
            contentContainerStyle={styles.list}
            accessibilityLabel="Conversation"
            ListHeaderComponent={
              <View>
                {state === "working" && (
                  // what it's doing now, as the desktop's chat says it (its status message: "Reading …", "Running tests")
                  <View style={styles.activity} accessibilityLabel="Working"><Spinner /><Text numberOfLines={1} style={{ flex: 1, color: t.c.idle, fontSize: 13.5 }}>{activityLine(term)}</Text></View>
                )}
                {state === "blocked" && <QuestionCard conn={conn} terminal={address} program={program} message={term.status?.msg} />}
                {view?.note ? <Text style={{ color: t.c.dim, fontSize: 12, textAlign: "center", marginVertical: 8 }}>{view.note}</Text> : null}
                {error ? <Text accessibilityLabel="Send error" style={{ color: t.c.blocked, fontSize: 12.5, marginVertical: 6 }}>{error}</Text> : null}
              </View>
            }
          />
          </ChatMachine.Provider>
          <Composer text={text} onChangeText={onText} attachments={attachments.map((a) => ({ name: a.name, path: a.path, error: a.error, uploading: a.uploading }))} onSend={() => void submit()} onAttach={() => router.push({ pathname: "/attach", params: { machine, address } })} onRemove={(name) => useAttachments.getState().remove(sessionKey, name)} line={<SessionRow machine={machine} address={address} program={program} meta={view?.meta} onError={setError} />} working={composeAction(state, text, attachments.length) === "interrupt"} />
        </View>
      )}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: { height: 58, flexDirection: "row", alignItems: "center", gap: 6, paddingRight: 8, borderBottomWidth: 1 },
  ib: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  chips: { flexDirection: "row", alignItems: "center", gap: 6, paddingLeft: 14, paddingRight: 10, paddingVertical: 6, borderBottomWidth: 1 },
  chat: { flex: 1 },
  list: { paddingHorizontal: 16, paddingVertical: 12 },
  activity: { flexDirection: "row", alignItems: "center", gap: 8, marginVertical: 8 },
});
