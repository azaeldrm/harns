import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { HarnsKeys } from "harns-keys";
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { AppState, FlatList, KeyboardAvoidingView, Platform, Pressable, StyleSheet, View } from "react-native";
import { Text, TextInput } from "@/ui/Text";
import { agentView, seenLabels } from "@harns/core/model/agents.js";
import { lastUserMessage, startPending, withPending } from "@harns/core/model/chat/pending.js";
import { COMPACT_MS, compactingActive, isCompactCommand, reconcileCompacting, screenCompactEnded, screenCompacting, startCompacting } from "@harns/core/model/chat/compact.js";
import { useLink } from "@/services/use-link";
import { HARNESSES, send } from "@/services/send";
import { useAgentSession } from "@/services/use-agent-session";
import { useAgentWalk } from "@/services/agent-walk";
import { attachFile, clipboardImage } from "@/services/attach-files";
import { useKeys, useTaking } from "@/services/keys";
import { openAgent } from "@/services/open-agent";
import { viewing } from "@/services/viewing";
import { AgentDrawer } from "@/ui/tree/AgentDrawer";
import { agentMenu, renameAgent } from "@/ui/agent-menu";
import { mmkvBacking } from "@/storage/mmkv";
import { Kept } from "@/storage/kept";
import { useMachines, useSettings, useTerminals, useUi } from "@/stores";
import { QuestionCard } from "@/ui/chat/QuestionCard";
import { PENDING_ON_PHONE_MS, chatActivity, composeAction, restoreAfterFailure, shouldShowPending } from "@/ui/chat/compose";
import { chatKey } from "@/ui/chat/keys";
import { useGlide } from "@/ui/chat/useGlide";
import { AWAY_PX, listRows, replyRows } from "@/ui/chat/list-rows";
import { ChatMachine, Row, StatusLine } from "@/ui/chat/rows";
import { SessionRow } from "@/ui/chat/SessionRow";
import { CommandMenu, useMenuItems } from "@/ui/chat/CommandMenu";
import { menuFor, menuTriggers, skillToken, typedInFull, withItem } from "@harns/core/model/chat/skills.js";
import { queueMessage, queuedFor, removeQueued, useQueue } from "@/services/queue";
import { Chip, Segmented } from "@/ui/components";
import { Composer, ENTER_AFTER_MS, GUTTER } from "@/ui/Composer";
import { useAttachments, type Attachment } from "@/stores/attachments";
import { Icon } from "@/ui/Icon";
import { InChatFont, useTheme } from "@/ui/theme";
import { FLAT, Modal, useStillScroll } from "@/ui/still";
import { TerminalPane } from "@/ui/terminal/TerminalPane";
import { useThrottled } from "@/ui/useThrottled";
import { useViewMode } from "@/ui/terminal/useViewMode";
import { views } from "@/ui/terminal/views";
import { useTopInset } from "@/ui/insets";
import { ChatPane } from "@/ui/panes";
import { useColumnPad } from "@/ui/useColumnPad";
import { useLandscape } from "@/ui/useLandscape";
import { MODEL_NAMES, buildHints, downloadModel, modelState, sizeLabel, openSettings, phoneRecording, recentTexts, useVoiceEngine } from "@/services/voice";
import type { ModelId, VoiceErrorCode } from "harns-voice";
import { background } from "@/services/background";

const drafts = new Kept<string>("drafts", 200, mmkvBacking());
// on-phone dictation in the chat on screen; the hints are read when a dictation stops: the machines, the other
// agents' folders, this one's, and the conversation (set by the chat on screen)
let chatHints = () => "";
let chatModel: ModelId = "whisper";
const recording = phoneRecording(() => chatModel, () => chatHints());

/** One agent: its chat (read from its session log) or its live terminal, one tap apart. */
const NONE: Attachment[] = [];
/** Holds the rows on screen in place (React Native's maintainVisibleContentPosition). */
const HOLD = { minIndexForVisible: 0 };
/** How long a message the log has waits for hc to say the agent is working. */
const TAKEN_MS = 4000;

export function AgentScreen({ at }: { at?: { machine: string; address: string } }) {
  const t = useTheme();
  const still = useStillScroll();
  const top = useTopInset();
  const landscape = useLandscape();
  // the top bar, the conversation, the skills menu and the composer share one centred column
  const pad = useColumnPad(GUTTER);
  const inset = pad - GUTTER;
  const params = useLocalSearchParams<{ machine: string; address: string }>();
  const { machine, address } = at ?? params;
  // a tablet's chat pane: no way back to draw (the machines are beside it), and leaving it empties the pane
  const pane = useContext(ChatPane);
  const leave = () => { if (pane) useUi.getState().select(undefined); else if (router.canGoBack()) router.back(); else router.replace("/"); };
  const [front, setFront] = useState(true);
  const behind = Boolean(pane) && !front; // still there under another tab, but nobody is looking at it
  const m = useMachines((s) => s.machines.find((x) => x.id === machine));
  const settings = useSettings();
  const { term, program, key, view, readable, setActive } = useAgentSession(machine, address) as ReturnType<typeof useAgentSession> & { setActive?: (active: boolean) => void };
  const linkConn = useLink(machine);
  const linking = useMachines((st) => st.states[machine]?.state === "connecting");
  // where it is (what's selected, on screen and notified) vs. this session there, which its draft, view, attachments and
  // queue belong to: hc reuses an address once its terminal ends, and none of that reaches the next program at it
  const place = `${machine}/${address}`;
  const [mode, switchTo] = useViewMode(key || place, readable, settings, views);
  useEffect(() => { setActive?.(mode === "chat" && !behind); }, [mode, behind, setActive]);
  const [text, setText] = useState(() => (key && drafts.get(key)) || "");
  const keepDraft = (v: string | null) => { if (key) drafts.set(key, v); };
  useEffect(() => { if (key) setText((cur) => cur || drafts.get(key) || ""); }, [key]);
  const [error, setError] = useState<string | null>(null);
  // what the error line offers (a voice failure's fixes), while that error is the one shown
  const [fixes, setFixes] = useState<{ for: string; actions: { label: string; run: () => void }[] } | null>(null);
  // the mic: a model on this phone, or none (Settings › Voice input)
  const engine = useVoiceEngine(settings);
  useEffect(() => {
    if (engine) chatModel = engine;
    chatHints = () => buildHints({
      machines: useMachines.getState().machines.map((x) => x.name),
      names: Object.values(useTerminals.getState().byMachine).flatMap((st) => Object.values(st?.terminals ?? {}))
        .map((x: any) => String(x?.foreground?.cwd ?? x?.cwd ?? "").split("/").filter(Boolean).pop() ?? ""),
      folder: term?.foreground?.cwd ?? term?.cwd ?? view?.path,
      recent: recentTexts(view?.messages ?? []),
    });
  });
  const [more, setMore] = useState(false);
  const [renaming, setRenaming] = useState<string | null>(null);
  useQueue((q) => q.rev); // the queued strip follows the queue
  // what's in the composer now, for a send that finishes after more was typed
  const textRef = useRef(text);
  textRef.current = text;
  // the message just sent, shown at once until the log has it (core/model/chat/pending.js, as the desktop)
  const [pending, setPending] = useState<any>(null);
  // an in-flight /compact (or /compress) sent from here, or spotted on the terminal screen when returning to chat
  const [compacting, setCompacting] = useState<any>(null);
  const [screenCompact, setScreenCompact] = useState(false);
  const working = term ? agentView(term).state === "working" : false;
  // the turn being written shows no numbers yet; one sent to an idle agent is a new turn, so the last one keeps its own
  const writing = working && !(pending && !pending.midTurn);
  const compactPending = compacting?.key === key && compactingActive(compacting, view?.messages ?? []);
  const compactingNow = Boolean(view?.meta?.compacting) || compactPending || screenCompact;
  const activity = chatActivity(term, working, compactingNow, view?.meta, program ? HARNESSES[program] : null, view?.messages);
  // E Ink repaints on every change: there the conversation and its status line change together, at most once a second
  const live = useMemo(() => ({ key, sent: pending?.at, messages: view?.messages, writing, activity }), [key, pending?.at, view?.messages, writing, activity]);
  const held = useThrottled(live, 1000, t.eink);
  // another session at this address, or a message just sent or taken: what's there now, never what was held before it
  const chat = held.key === live.key && held.sent === live.sent ? held : live;
  const shown = useMemo(() => withPending(chat.messages ?? [], pending, Date.now(), PENDING_ON_PHONE_MS), [chat.messages, pending]);
  useEffect(() => {
    if (!compacting) return;
    if (working && !compacting.seenWorking) { setCompacting((c: any) => (c === compacting ? { ...c, seenWorking: true } : c)); return; }
    if (!compactPending || (compacting.seenWorking && !working)) setCompacting(null);
  }, [compacting, compactPending, working]);
  useEffect(() => {
    if (!compacting) return;
    const id = setTimeout(() => setCompacting((c: any) => (c === compacting ? null : c)), COMPACT_MS);
    return () => clearTimeout(id);
  }, [compacting]);
  useEffect(() => { setScreenCompact(false); }, [key]);
  // check the terminal screen only while working or tracking a compaction, so idle chat opens skip extra terminal.read RPCs
  useEffect(() => {
    if (mode !== "chat" || !linkConn || !readable) return;
    if (!working && !screenCompact && !compactPending) return;
    let gone = false;
    const probe = () => {
      void linkConn.call("terminal.read", { terminal: address, lines: 12 }, 10_000)
        .then((r: any) => {
          if (gone) return;
          const screen = r?.text ?? "";
          const on = screenCompacting(screen);
          const ended = screenCompactEnded(screen);
          setScreenCompact(on);
          setCompacting((c: any) => (c?.key === key ? reconcileCompacting(c, { on, ended, working }) : c));
        })
        .catch(() => {});
    };
    probe();
    if (!screenCompact && !compactPending) return () => { gone = true; };
    const id = setInterval(probe, 2500);
    return () => { gone = true; clearInterval(id); };
  }, [mode, linkConn, readable, address, key, term?.status?.state, term?.turn, screenCompact, compactPending, working]);
  // the log has it but hc doesn't say "working" yet (they come apart, in either order): its line stays until then, so it
  // doesn't go and come back
  const [taken, setTaken] = useState<any>(null);
  useEffect(() => {
    if (!shown.done) return;
    setTaken(lastUserMessage(chat.messages ?? []));
    setPending(null);
  }, [shown.done]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!taken) return;
    if (working) { setTaken(null); return; }
    const id = setTimeout(() => setTaken(null), TAKEN_MS);
    return () => clearTimeout(id);
  }, [taken, working]);
  const waiting = pending ? pending.state : shown.rows.length > 0 && shown.rows.at(-1) === taken ? "sent" : undefined;
  useEffect(() => {
    if (!pending) return;
    const id = setTimeout(() => setPending((p: any) => (p === pending ? null : p)), PENDING_ON_PHONE_MS);
    return () => clearTimeout(id);
  }, [pending]);
  const data = useMemo(() => {
    const sent = pending && !shown.done ? shown.rows.slice(-1) : [];
    return listRows([...replyRows(chat.messages ?? [], chat.writing), ...sent]).reverse();
  }, [chat.messages, chat.writing, shown, pending]);
  // scrolled up to read: what's on screen stays where it is, whatever arrives or changes below it. At the newest message
  // it's off, so new ones show as they come. Tapping send goes back to the newest; a dictation that sends itself
  // (`said`) doesn't: it goes seconds after the person stopped talking, when they may be reading further up.
  const list = useRef<FlatList>(null);
  const [away, setAway] = useState(false);
  const [sends, setSends] = useState(0);
  useEffect(() => { if (sends) list.current?.scrollToOffset({ offset: 0, animated: false }); }, [sends]);
  const onFile = useCallback((path: string) => router.push({ pathname: "/files", params: { machine, address, path } }), [machine, address]);
  // this conversation is on screen while it's in front: its notifications go, and none are posted for it meanwhile
  useFocusEffect(useCallback(() => { viewing.set(place); useUi.getState().select(place); setFront(true); return () => { setFront(false); if (viewing.get() === place) viewing.set(null); }; }, [place]));
  const attachments = useAttachments((s) => s.bySession[key]) ?? NONE;
  const pasted = useAttachments((s) => s.paste[key]);
  useEffect(() => {
    if (!pasted) return;
    setText((cur) => { const next = cur ? `${cur} ${pasted}` : pasted; if (key) drafts.set(key, next); return next; });
    useAttachments.getState().takePaste(key);
  }, [pasted, key]);
  // looking at a finished agent (chat or terminal, the app in front) is seeing it, as on the desktop: raise herdr.seen
  // to its turn so its check goes, here and there
  const seen = term ? seenLabels(term) : null;
  useEffect(() => {
    if (!seen || !linkConn || behind || AppState.currentState !== "active") return;
    void linkConn.call("terminal.label", { terminal: address, labels: seen }).catch(() => {});
  }, [seen?.["herdr.seen"], linkConn, address, behind]); // eslint-disable-line react-hooks/exhaustive-deps
  // its skills and commands, for the menu above the box: read when a trigger is typed (and kept fresh while it's up)
  const typing = Boolean(program && HARNESSES[program] && skillToken(text, menuTriggers(HARNESSES[program])));
  const menuItems = useMenuItems(key, linkConn, program, term?.pid, term?.foreground?.cwd ?? term?.cwd, view?.path, typing);
  const harness = program ? HARNESSES[program] : null;
  // Esc closes the menu until more is typed
  const [menuOff, setMenuOff] = useState<string | null>(null);
  const menu = useMemo(() => (mode === "chat" && menuOff !== text && harness ? menuFor(harness, menuItems, text) : null), [mode, menuOff, text, harness, menuItems]);
  // the row a hardware keyboard's arrows are on: the first again as what's typed changes
  const [menuAt, setMenuAt] = useState<{ for: string; row: number }>({ for: "", row: 0 });
  const menuRow = menu && menuAt.for === menu.token.query ? Math.min(menuAt.row, menu.items.length - 1) : 0;
  const stop = async () => {
    setCompacting(null);
    setScreenCompact(false);
    await linkConn?.call("terminal.interrupt", { terminal: address }, 30_000).catch(() => {});
  };
  const { glide, endGlide, scrolled } = useGlide(list);
  const pasteImage = async () => { const image = await clipboardImage(); if (image) await attachFile(machine, address, image); };
  // what Enter and Tab do in the menu, once the last letters typed have reached it
  const menuEnter = useRef((_send: boolean) => {});
  menuEnter.current = (send) => {
    const item = menu?.items[menuRow];
    if (menu && item && !(send && typedInFull(text, item))) onText(withItem(text, menu.token, item));
    else if (send && text.trim()) background(submit());
  };
  useKeys((k) => {
    if (k === "menuUp" || k === "menuDown") { if (menu) setMenuAt({ for: menu.token.query, row: (menuRow + (k === "menuUp" ? -1 : 1) + menu.items.length) % menu.items.length }); return true; }
    if (k === "menuEnter" || k === "menuPick") { setTimeout(() => menuEnter.current(k === "menuEnter"), ENTER_AFTER_MS); return true; }
    if (k === "scrollUp" || k === "scrollDown") { glide(k === "scrollUp" ? 1 : -1); return true; }
    if (k === "scrollEnd") { endGlide(); return true; }
    const does = chatKey(k, { mode, readable, menu: Boolean(menu), working: working && mode === "chat", leaves: Boolean(pane) || !router.canGoBack() });
    if (does === "closeMenu") setMenuOff(text);
    else if (does === "stop") background(stop());
    else if (does === "leave") leave();
    else if (does) switchTo(does);
    return does !== null;
  });
  useTaking("views", readable);
  useTaking("scroll", mode === "chat");
  useTaking("menu", Boolean(menu));
  useAgentWalk((m, a) => openAgent(m, a, "replace"), !pane); // a tablet's panes walk them from the machines
  // closed while open (it and its terminal removed): the chat closes too, back to where it was opened from
  const hadTerm = useRef(false);
  useEffect(() => {
    if (term) { hadTerm.current = true; return; }
    if (hadTerm.current) { hadTerm.current = false; leave(); }
  }, [term]); // eslint-disable-line react-hooks/exhaustive-deps
  const back = pane ? <View style={styles.noBack} /> : <Pressable accessibilityLabel="Back" onPress={leave} style={styles.ib}><View style={{ transform: [{ rotate: "180deg" }] }}><Icon name="chevron-right" size={22} /></View></Pressable>;
  if (!term || !m) return (
    // an agent that ended (or a notification for one that's gone): say so, with the way back; opened by a link before its
    // machine is up, it may well be there
    <View style={[styles.screen, { backgroundColor: t.c.background, paddingTop: top }]} accessibilityLabel="Agent">
      <View style={[styles.header, { paddingLeft: inset, paddingRight: inset + GUTTER - 12, borderBottomColor: t.c.lineSoft }]}>
        {back}
      </View>
      <InChatFont><Text style={{ color: t.c.idle, padding: 24 }}>{m && linking ? `Connecting to ${m.name}…` : "This agent is gone."}</Text></InChatFont>
    </View>
  );
  // a dictation that failed: its line, and what fixes it (the permission, the model)
  const voiceFailed = (line: string, code?: VoiceErrorCode) => {
    setError(line);
    if (code === "permission") setFixes({ for: line, actions: [{ label: "Open settings", run: openSettings }] });
    else if (code === "noModel") {
      const st = modelState(chatModel);
      const upd = st?.status === "update";
      setFixes({ for: line, actions: [
        { label: `${upd ? "Update" : "Download"} (${sizeLabel(st?.size ?? 0)})`, run: () => { downloadModel(chatModel); setError(`${upd ? "Updating" : "Downloading"} ${MODEL_NAMES[chatModel]}. Settings › Speech to text shows how far.`); } },
      ] });
    }
    else setFixes(null);
  };
  const v = agentView(term);
  const state = v.state;
  const conn = linkConn;
  const textNow = text;
  const onText = (s: string) => { setText(s); keepDraft(s || null); };
  const submit = async (said?: string) => {
    const text = said ?? textNow;
    if (composeAction(state, text, attachments.length) === "interrupt") return stop();
    const landed = attachments.filter((a) => a.path).map((a) => a.path!);
    if (!conn || (!text.trim() && !landed.length)) return;
    if (attachments.some((a) => a.uploading)) { setError("Still sending a file: one moment."); return; }
    const sending = text;
    setText(""); setError(null);
    if (said === undefined) { setAway(false); setSends((n) => n + 1); }
    // shown at once, as the desktop: not a slash command (it isn't a message) nor an answer to a question
    const mark = shouldShowPending(sending, state) ? startPending(view?.messages ?? [], sending, { state: "sending", images: landed, midTurn: state === "working" }) : null;
    if (mark) setPending(mark);
    const compactMark = !landed.length && state !== "blocked" && isCompactCommand(sending, program ? HARNESSES[program] : null) ? startCompacting(view?.messages ?? [], { key }) : null;
    if (compactMark) setCompacting(compactMark);
    else if (mark) setCompacting(null);
    const update = (next: any) => setPending((p: any) => (p && p.at === mark?.at ? next(p) : p));
    try {
      await send(conn, { program, terminal: address, status: state, text: sending, imagePaths: landed, sessionPath: view?.path });
      if (mark) update((p: any) => ({ ...p, state: "sent" }));
      keepDraft(textRef.current || null); // keep anything typed while it was sending
      useAttachments.getState().sent(key, landed); // and anything attached meanwhile
    } catch (e) {
      const code = (e as { code?: string }).code;
      if (code === "unconfirmed" && mark) {
        // most likely typed: it stays in the chat, marked, rather than back in the box to be sent twice
        update((p: any) => ({ ...p, state: "unconfirmed" }));
        keepDraft(textRef.current || null);
        useAttachments.getState().sent(key, landed);
        setError("No answer yet over a slow connection: it may already have arrived. Check the chat before sending it again.");
        return;
      }
      if (mark) update(() => null);
      if (compactMark && code !== "unconfirmed") setCompacting((c: any) => (c?.at === compactMark.at ? null : c));
      // never lose what was typed: what was sent comes back, ahead of anything typed since
      setText((cur) => { const next = restoreAfterFailure(cur, sending); keepDraft(next); return next; });
      setError(code === "blocked" ? "It's waiting on a question: answer it first."
        : code === "unconfirmed" ? "No answer yet over a slow connection: it may already have arrived. Check the chat before sending it again."
        : "Couldn't send. Your message is still here.");
    }
  };

  /** Long-press send → queue: held until this agent's turn ends, then sent (one per turn, oldest first). */
  const queueIt = () => {
    const landed = attachments.filter((a) => a.path).map((a) => a.path!);
    if (!text.trim() && !landed.length) return;
    if (attachments.some((a) => a.uploading)) { setError("Still sending a file: one moment."); return; }
    queueMessage(key, { text, imagePaths: landed, program, sessionPath: view?.path });
    setText(""); setError(null); keepDraft(null);
    useAttachments.getState().clear(key);
  };

  // where it runs and the chat/terminal toggle: a row under the header, or on its side in the header, which is then the
  // only bar
  const where = (
    <>
      <Chip icon="server" label={m.name} a11y={`machine ${m.name}`} />
      {HARNESSES[program ?? ""]?.folder !== false && <Chip icon="folder" label={v.folder} shrink />}
      {state === "blocked" && <Chip label="Needs you" tone="needs" />}
    </>
  );
  const toggle = readable && <Segmented items={[{ key: "chat", icon: "message", label: "Chat" }, { key: "terminal", icon: "terminal", label: "Terminal" }]} value={mode} onChange={switchTo} />;

  return (
    <AgentDrawer enabled={!pane && mode !== "terminal"}>
    <KeyboardAvoidingView style={[styles.screen, { backgroundColor: t.c.background, paddingTop: top }]} behavior={Platform.OS === "android" ? "height" : "padding"} accessibilityLabel="Agent">
      <View testID="top-bar" style={[styles.header, { paddingLeft: inset, paddingRight: inset + GUTTER - 12, borderBottomColor: t.c.lineSoft }]}>
        {back}
        {/* the session's name alone, on up to two lines; its machine and folder are on the row below (at its right in landscape) */}
        <Text numberOfLines={2} style={{ flex: 1, color: t.c.foreground, fontSize: 15, lineHeight: 20, fontWeight: "600" }}>{v.title}</Text>
        {landscape && <View testID="header-chips" style={styles.headerChips}>{where}{toggle}</View>}
        <Pressable accessibilityLabel="More" onPress={() => setMore(true)} style={styles.ib}><Icon name="more" size={22} /></Pressable>
      </View>
      {!landscape && (
        <View testID="chip-row" style={[styles.chips, { paddingHorizontal: pad, borderBottomColor: t.c.lineSoft }]}>
          {where}
          <View style={{ flex: 1 }} />
          {/* chat or terminal, at the row's end: the header keeps only the title and ⋯ */}
          {toggle}
        </View>
      )}
      {mode === "terminal" ? (
        <TerminalPane machine={machine} address={address} />
      ) : (
        // everything under the header is the chat's, in the Chat font: text drawn with @/ui/Text takes it from here
        <InChatFont>
          <View style={[styles.chat, { backgroundColor: t.c.canvas }]}>
            <ChatMachine.Provider value={machine}>
            <View style={styles.chat}>
            <FlatList
              {...still}
              ref={list}
              data={data}
              inverted
              keyExtractor={(r: any) => r.id}
              renderItem={({ item }) => <Row row={item} onFile={onFile} />}
              onScroll={({ nativeEvent: { contentOffset: { y }, contentSize, layoutMeasurement } }) => { setAway(y > AWAY_PX); scrolled(y, Math.max(0, (contentSize?.height ?? 0) - (layoutMeasurement?.height ?? 0))); }}
              scrollEventThrottle={16}
              maintainVisibleContentPosition={away ? HOLD : undefined}
              // off (Android's default is on): holding the position skips the first row still attached, so with clipping
              // a reply taller than the screen would leave it nothing to hold on to
              removeClippedSubviews={false}
              // rows are memoised by their key (which digests their content); render in small batches, keep a short window
              initialNumToRender={10}
              maxToRenderPerBatch={6}
              windowSize={9}
              contentContainerStyle={[styles.list, { paddingHorizontal: pad }]}
              accessibilityLabel="Conversation"
              ListHeaderComponent={
                <View>
                  {/* what it's doing now, as the desktop's chat says it (its status message: "Reading …", "Running tests") */}
                  <StatusLine activity={chat.activity} pending={waiting} program={program} place={place} />
                  {state === "blocked" && <QuestionCard conn={conn} terminal={address} program={program} message={term.status?.msg} keys={!text.trim() && !attachments.length} />}
                  {view?.note ? <Text style={{ color: t.c.dim, fontSize: 12, textAlign: "center", marginVertical: 8 }}>{view.note}</Text> : null}
                  {error ? <Text accessibilityLabel="Send error" style={{ color: t.c.blocked, fontSize: 12.5, marginTop: 6, marginBottom: fixes?.for === error ? 0 : 6 }}>{error}</Text> : null}
                  {error && fixes?.for === error ? (
                    <View style={styles.fixes}>
                      {fixes.actions.map((a) => (
                        <Pressable key={a.label} onPress={a.run} accessibilityRole="button" accessibilityLabel={a.label} hitSlop={8}>
                          <Text style={[{ color: t.c.accent, fontSize: 12.5, fontWeight: "500" }, t.eink && styles.link]}>{a.label}</Text>
                        </Pressable>
                      ))}
                    </View>
                  ) : null}
                </View>
              }
            />
            {menu && <CommandMenu menu={menu} onPick={(item) => onText(withItem(text, menu.token, item))} gutter={pad} row={HarnsKeys.hasKeyboard() ? menuRow : undefined} />}
            </View>
            </ChatMachine.Provider>
            <Composer oneRow={landscape} gutter={pad} top={<Queued owner={key} />} onQueue={queueIt} onPasteImage={() => background(pasteImage())} text={text} onChangeText={onText} attachments={attachments.map((a) => ({ name: a.name, path: a.path, error: a.error, uploading: a.uploading }))} onSend={(said) => background(submit(said))} sendSaid={settings.voiceAfter === "send"} onAttach={() => router.push({ pathname: "/attach", params: { machine, address } })} onRemove={(name) => useAttachments.getState().remove(key, name)} line={<SessionRow machine={machine} address={address} program={program} meta={view?.meta} onError={setError} />} working={composeAction(state, text, attachments.length) === "interrupt"} record={engine ? recording : undefined} onError={(line, code) => (code ? voiceFailed(line, code) : setError(line))} />
          </View>
        </InChatFont>
      )}
      {more && (
        <Modal transparent animationType="fade" onRequestClose={() => { setMore(false); setRenaming(null); }} statusBarTranslucent>
          <Pressable style={{ flex: 1 }} onPress={() => { setMore(false); setRenaming(null); }} accessibilityLabel="Close" />
          <View style={[styles.menu, { top: top + 52, right: 10 + inset + (pane?.right ?? 0), backgroundColor: t.c.raised, borderColor: t.c.border }, t.eink && FLAT]} accessibilityLabel="More">
            {renaming != null ? (
              <View style={styles.rename}>
                <TextInput accessibilityLabel="New name" value={renaming} onChangeText={setRenaming} autoFocus selectTextOnFocus style={[styles.renameInput, { color: t.c.foreground, borderColor: t.c.border }]} />
                <Pressable accessibilityRole="button" accessibilityLabel="Save name" onPress={async () => { const name = renaming; setRenaming(null); setMore(false); await renameAgent(machine, address, name); }} style={[styles.save, { backgroundColor: t.c.accent }]}>
                  <Text style={{ color: t.c.onAccent, fontWeight: "600" }}>Save</Text>
                </Pressable>
              </View>
            ) : (
              // its own pages, then what a long press on the home screen offers (core/model/agent-menu.js)
              [([["files", "files", "Files"], ["changes", "file-text", "Changes"], ["pr", "git-pull-request", "Pull request"]] as const).map(([tab, icon, label]) => ({
                id: tab, icon, label, danger: false, onPress: () => { setMore(false); router.push({ pathname: "/files", params: { machine, address, tab } }); },
              })), ...agentMenu(machine, address, term, { inChat: true, done: () => setMore(false), rename: setRenaming, closed: () => { setMore(false); leave(); } })]
                .map((g, i) => (
                  <View key={i} style={i > 0 ? [styles.menuGroup, { borderTopColor: t.c.border }] : undefined}>
                    {g.map((r) => (
                      <Pressable key={r.id} accessibilityRole="button" accessibilityLabel={r.label} style={({ pressed }) => [styles.menuItem, pressed && !t.eink && { backgroundColor: t.c.selected }]} onPress={r.onPress}>
                        <Icon name={r.icon} size={18} color={r.danger ? t.c.blocked : t.c.foreground} />
                        <Text style={{ color: r.danger ? t.c.blocked : t.c.foreground, fontSize: 15 }}>{r.label}</Text>
                      </Pressable>
                    ))}
                  </View>
                ))
            )}
          </View>
        </Modal>
      )}
    </KeyboardAvoidingView>
    </AgentDrawer>
  );
}

/** Messages queued for after this turn (hold send and slide up), inside the box above the text, oldest first, each with a × to drop it. */
function Queued({ owner }: { owner: string }) {
  const t = useTheme();
  useQueue((q) => q.rev);
  const list = queuedFor(owner);
  if (!list.length) return null;
  return (
    <View style={styles.queued} testID="queued">
      {list.map((m, i) => (
        <View key={`${i}-${m.text}`} style={[styles.queuedItem, { backgroundColor: t.c.hover }, t.eink && { backgroundColor: t.c.background, borderWidth: 1, borderColor: t.c.border }]}>
          <Icon name="clock" size={14} />
          <Text numberOfLines={1} style={{ flex: 1, color: t.c.idle, fontSize: 13 }}>{m.text || `${m.imagePaths.length} file${m.imagePaths.length === 1 ? "" : "s"}`}</Text>
          <Text style={{ color: t.c.dim, fontSize: 11.5 }}>after this turn</Text>
          <Pressable onPress={() => removeQueued(owner, i)} hitSlop={10} accessibilityRole="button" accessibilityLabel={`Don't send ${m.text.slice(0, 30)}`}><Icon name="x" size={14} /></Pressable>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  fixes: { flexDirection: "row", gap: 16, marginTop: 4, marginBottom: 6 },
  // E Ink's accent is the text's black, so a text button is underlined
  link: { textDecorationLine: "underline" },
  // the 40 px icon buttons put the back arrow's visible edge 16 px in with no padding, and ⋯'s 16 px from the right with 4
  header: { height: 58, flexDirection: "row", alignItems: "center", gap: 6, borderBottomWidth: 1 },
  // the title gives way first (it takes what these leave), down to about a third of the bar; then the folder is cut short
  headerChips: { flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 0, maxWidth: "60%" },
  // the header's gap after it makes the gutter
  noBack: { width: GUTTER - 6 },
  ib: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  menu: { position: "absolute", minWidth: 210, borderRadius: 14, borderWidth: 1, paddingVertical: 6, elevation: 8 },
  menuItem: { flexDirection: "row", alignItems: "center", gap: 12, height: 46, paddingHorizontal: 16 },
  menuGroup: { borderTopWidth: StyleSheet.hairlineWidth, marginTop: 4, paddingTop: 4 },
  rename: { flexDirection: "row", gap: 8, padding: 10, width: 280 },
  renameInput: { flex: 1, height: 42, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12 },
  save: { height: 42, paddingHorizontal: 14, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  // inside the box, above the text: rows inset like its buttons, rounded to sit inside its corners
  queued: { gap: 6, paddingBottom: 8 },
  queuedItem: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12, height: 36, borderRadius: 18 },
  chips: { flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: 6, borderBottomWidth: 1 },
  chat: { flex: 1 },
  list: { paddingVertical: 12 },
});
