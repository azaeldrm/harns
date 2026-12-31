import { cloneElement, createContext, memo, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { Image, Linking, Pressable, StyleSheet, View } from "react-native";
import { openAgent } from "@/services/open-agent";
import { Modal } from "../still";
import { Text } from "@/ui/Text";
import Markdown, { MarkdownIt, renderRules } from "react-native-markdown-display";
import { fileLinks, linkTarget, splitUrls } from "./links";
import { KINDS, stepLabel, stepText, summary } from "@harns/core/model/chat/transcript.js";
import { tokens } from "@harns/core/model/chat/runs-with.js";
import { turnDuration } from "@harns/core/model/time.js";
import { Icon, type IconName } from "../Icon";
import { useSentImage } from "@/services/sent-images";
import { useMachines, useSettings, useTerminals } from "@/stores";
import { MONO_FONTS, useTheme } from "../theme";
import { Spinner } from "../motion/Spinner";
import { useMotion } from "../motion/useMotion";
import { AgentIcon } from "../tree/marks";
import type { Program } from "../ProgramLogo";
import { senderName } from "@harns/core/model/chat/hc-notes.js";
import { agentView } from "@harns/core/model/agents.js";
import { Diagram } from "./Diagram";
import { CopyButton } from "./CopyButton";

/**
 * Markdown as the desktop reads it. `file:` links, which agents write for files (`[ops.rs](file:///srv/…/ops.rs)`), are
 * links Files opens, though markdown-it refuses them by default. Only bare `http(s)://` addresses are made links, as in
 * the person's bubble, so a file name like `main.rs` or `README.md` isn't taken for a web address.
 */
export const markdownParser = MarkdownIt({ typographer: true, linkify: true });
const validateLink = markdownParser.validateLink.bind(markdownParser);
markdownParser.validateLink = (url: string) => /^file:/i.test(url.trim()) || validateLink(url);
markdownParser.linkify.set({ fuzzyLink: false });

/**
 * The renderer's own rules, with the text that holds a block's words (paragraphs, headings, list items and table cells
 * through their textgroup, and code blocks) selectable, so a long press selects and copies a reply as it does the
 * person's own message.
 */
const selectable = (rule?: (...a: any[]) => any) => (...a: any[]) => cloneElement(rule!(...a), { selectable: true });
const selectableFence = selectable(renderRules.fence);
/** A ```mermaid block drawn by Pele (Diagram), as the desktop does; any other fence as code. */
export const fenceRule = (node: any, children: any, parent: any, styles: any, ...rest: any[]) =>
  String(node.sourceInfo ?? "").trim().split(/\s+/)[0].toLowerCase() === "mermaid"
    ? <Diagram key={node.key} source={String(node.content ?? "").replace(/\n$/, "")} codeStyle={styles.fence} />
    : selectableFence(node, children, parent, styles, ...rest);
export const SELECTABLE_RULES = {
  textgroup: selectable(renderRules.textgroup),
  code_block: selectable(renderRules.code_block),
  fence: fenceRule,
};

/** A reply's rules: those, and each code block with a button that copies just it (a drawn diagram has none). */
const copyable = (rule: (...a: any[]) => any) => function codeWithCopy(node: any, ...rest: any[]) {
  const drawn = rule(node, ...rest);
  if (drawn.type === Diagram) return drawn;
  return (
    <View key={node.key}>
      {drawn}
      <View style={styles.codeCopy}><CopyButton text={String(node.content ?? "").replace(/\n$/, "")} label="Copy code" /></View>
    </View>
  );
};
const REPLY_RULES = { ...SELECTABLE_RULES, code_block: copyable(SELECTABLE_RULES.code_block), fence: copyable(fenceRule) };

/** Opens a link from chat: a web address in the browser, a file in Files (`onFile`); returns false (handled here). */
export function openLink(url: string, onFile?: (path: string) => void): boolean {
  const target = linkTarget(url);
  if (target?.kind === "web") void Linking.openURL(target.url).catch(() => {});
  else if (target?.kind === "file") onFile?.(target.path);
  return false;
}

/** The machine the chat's session runs on, for fetching the images placed beside it. */
export const ChatMachine = createContext<string | undefined>(undefined);
/** The harness running the chat's session, for labels that depend on what it records. */
export const ChatProgram = createContext<string | undefined>(undefined);

/** One row of the chat (list-rows.ts): a message, a group of steps, the line under a reply, a note. */
export const Row = memo(function Row({ row, onFile }: { row: any; onFile?: (path: string) => void }) {
  if (row.kind === "message" && row.role === "user" && row.from) return <FromMessage text={row.text} from={row.from} />;
  if (row.kind === "message") return row.role === "user" ? <UserMessage text={row.text} images={row.images} pending={row.pending ? row.state : undefined} /> : <Assistant text={row.text} onFile={onFile} />;
  if (row.kind === "notice") return <Notice text={row.text} terminal={row.terminal} />;
  if (row.kind === "compact") return <CompactDivider text={row.text} />;
  if (row.kind === "tools") return <Steps calls={row.calls} />;
  if (row.kind === "copy") return <ReplyLine row={row} />;
  return null;
}, (a, b) => a.row.key === b.row.key && a.row.state === b.row.state && a.onFile === b.onFile); // a row's key digests its content

/**
 * A message another agent sent with `hc send` (core's hc-notes.js): on the left, as it isn't the person's, in an
 * outlined bubble under its sender's name, apart from this agent's own replies (plain text, no bubble).
 */
function FromMessage({ text, from }: { text: string; from: { address: string; name: string | null; machine?: string | null } }) {
  const t = useTheme();
  const here = useContext(ChatMachine);
  const machineId = useMachines((s) => (from.machine ? s.machines.find((m) => m.name === from.machine)?.id : here));
  const name = useTerminals((s) => {
    const terminals = machineId ? s.byMachine[machineId]?.terminals : undefined;
    return senderName({ ...from, machine: null }, (a: string) => agentTitle(terminals, a.split("/").pop() ?? a));
  });
  return (
    <View style={styles.from} accessibilityLabel={`message from ${name}`}>
      <View style={styles.fromHead}>
        <Icon name="bot-small" size={12} color={t.c.dim} />
        <Text style={{ color: t.c.dim, fontSize: 11.5 }} numberOfLines={1}>From {name}</Text>
      </View>
      <View style={[styles.fromBubble, { borderColor: t.c.border }]}>
        <Text style={[styles.body, { color: t.c.foreground }]} selectable>{text}</Text>
      </View>
    </View>
  );
}

/**
 * An agent session's title as the tree shows it, for naming a sender: the terminal's own when it's an agent, else its
 * parent agent's (a helper terminal an agent started); null for anything else (a plain or finished shell says nothing).
 */
export function agentTitle(terminals: Record<string, any> | undefined, address: string): string | null {
  const term = terminals?.[address];
  if (!term) return null;
  const v = agentView(term);
  if (v.program) return v.title;
  return term.parent && term.parent !== address ? agentTitle(terminals, String(term.parent).split("/").pop()!) : null;
}

/**
 * hc's notice about a terminal the agent started (it exited, it's blocked): centred, small, outlined as another agent's
 * message is; a tap opens that terminal while it's still there.
 */
function Notice({ text, terminal }: { text: string; terminal: string | null }) {
  const t = useTheme();
  const machine = useContext(ChatMachine);
  const address = terminal?.split("/").pop() ?? null;
  const there = useTerminals((s) => Boolean(machine && address && s.byMachine[machine]?.terminals?.[address]));
  const open = there ? () => openAgent(machine!, address!) : undefined;
  return (
    <Pressable onPress={open} disabled={!open} accessibilityRole={open ? "button" : "text"} accessibilityLabel={`hc: ${text}`} style={[styles.notice, { borderColor: t.c.border }]}>
      <Icon name="terminal" size={12} color={t.c.dim} />
      <Text style={{ color: t.c.dim, fontSize: 12, flexShrink: 1 }} numberOfLines={2}>{text}</Text>
    </Pressable>
  );
}

/** A context compaction boundary: flanking hairlines around a quiet pill naming what happened and any token drop. */
function CompactDivider({ text }: { text: string }) {
  const t = useTheme();
  return (
    <View style={styles.compact} accessibilityRole="text" accessibilityLabel={text}>
      <View style={[styles.compactRule, { backgroundColor: t.c.border }]} />
      <View style={[styles.compactPill, { borderColor: t.c.border }]}>
        <Icon name="layers" size={12} color={t.c.dim} />
        <Text style={{ color: t.c.dim, fontSize: 12 }} numberOfLines={1}>{text}</Text>
      </View>
      <View style={[styles.compactRule, { backgroundColor: t.c.border }]} />
    </View>
  );
}

/** Where a message just sent from the phone is, until the session's log has it (core/model/chat/pending.js). */
export const PENDING_TEXT: Record<string, string> = {
  sending: "Sending…",
  sent: "Waiting for the agent to take it",
  unconfirmed: "No confirmation yet: check before sending again",
};

/**
 * The person's message: its images above it (as the desktop), then the bubble. One sent from here that the log doesn't
 * have yet (`pending`) shows at once, faded, with a mark beside it. It's as tall as it will be once the log has it, so
 * the conversation doesn't move then; StatusLine says where it is in words.
 */
function UserMessage({ text, images, pending }: { text: string; images?: string[]; pending?: string }) {
  const { eink } = useTheme();
  return (
    <View style={pending && !eink ? styles.faded : undefined} accessibilityLabel={pending ? `not yet received: ${PENDING_TEXT[pending] ?? pending}` : undefined}>
      {images?.length ? (
        <View style={styles.sent}>
          <View style={styles.thumbs}>{images.map((p, i) => <SentImage key={`${i}-${p}`} path={p} />)}</View>
          {text ? <UserBubble text={text} pending={pending} /> : null}
        </View>
      ) : <UserBubble text={text} pending={pending} />}
    </View>
  );
}

function PendingIcon({ state, size }: { state: string; size: number }) {
  const t = useTheme();
  if (state === "sending") return <Spinner size={size} color={t.c.dim} />;
  return <Icon name={state === "unconfirmed" ? "question" : "clock"} size={size} color={state === "unconfirmed" ? t.c.working : t.c.dim} />;
}

/** The desktop chat's spark, a frame every SPARK_MS. */
const SPARK = ["·", "✢", "✶", "✻", "✽", "✻", "✶", "✢"];
const SPARK_MS = 120;

/** The working line's mark in the colour styles that have no orbs; one still star with animations off. */
function Spark() {
  const t = useTheme();
  const animate = useMotion();
  const [frame, setFrame] = useState(0);
  useEffect(() => {
    if (!animate) return;
    const id = setInterval(() => setFrame((f) => (f + 1) % SPARK.length), SPARK_MS);
    return () => clearInterval(id);
  }, [animate]);
  return (
    <View style={styles.spark} accessible accessibilityLabel="working">
      <Text testID="spark" style={[styles.sparkText, { color: t.c.accent }]}>{animate ? SPARK[frame] : "✻"}</Text>
    </View>
  );
}

/**
 * The line under the conversation: what the agent is doing now, else where the message just sent is. One line of one
 * height for both, and the turn's numbers (Stats) take the same, so going from one to the next moves nothing. The
 * working mark is the desktop's: in Monochrome the agent's orb, the one it wears in the tree (`program` at `place`,
 * its machine/address), else the spark.
 */
export function StatusLine({ activity, pending, program, place = "" }: { activity?: string; pending?: string; program?: string | null; place?: string }) {
  const t = useTheme();
  const orb = t.name === "mono" && Boolean(program);
  if (activity) return (
    <View style={[styles.status, orb && styles.withOrb]} accessibilityLabel="Working">
      {orb ? <View style={styles.orb}><AgentIcon program={program as Program} state="working" keyFor={place} size={20} /></View> : <Spark />}
      <Text numberOfLines={1} style={{ flex: 1, color: t.c.idle, fontSize: 13.5 }}>{activity}</Text>
    </View>
  );
  if (!pending) return null;
  return (
    <View style={styles.status} testID={`status-${pending}`}>
      <PendingIcon state={pending} size={15} />
      <Text numberOfLines={1} style={{ flex: 1, color: pending === "unconfirmed" ? t.c.working : t.c.idle, fontSize: 13.5 }}>{PENDING_TEXT[pending] ?? pending}</Text>
    </View>
  );
}

/** An image placed beside the agent: its preview (tap for the whole image), else a chip with its name. */
function SentImage({ path }: { path: string }) {
  const t = useTheme();
  const uri = useSentImage(useContext(ChatMachine), path);
  const [open, setOpen] = useState(false);
  const name = path.split(/[\\/]/).pop() || "Pasted image";
  if (uri === null) return (
    <View style={[styles.imgChip, { backgroundColor: t.c.raised }]} accessibilityLabel={`image ${name}`}>
      <Icon name="image" size={14} />
      <Text numberOfLines={1} style={{ color: t.c.idle, fontSize: 12.5, maxWidth: 200 }}>{name}</Text>
    </View>
  );
  return (
    <>
      <Pressable onPress={() => uri && setOpen(true)} accessibilityRole="imagebutton" accessibilityLabel={`image ${name}`}
        style={[styles.thumb, { backgroundColor: t.c.raised, borderColor: t.c.border }]}>
        {uri ? <Image source={{ uri }} style={StyleSheet.absoluteFill} resizeMode="cover" /> : null}
      </Pressable>
      {open && uri ? (
        <Modal transparent animationType="fade" onRequestClose={() => setOpen(false)} statusBarTranslucent>
          <Pressable style={[styles.viewer, t.eink && { backgroundColor: t.c.background }]} onPress={() => setOpen(false)} accessibilityLabel="Close image">
            <Image source={{ uri }} style={styles.full} resizeMode="contain" />
          </Pressable>
        </Modal>
      ) : null}
    </>
  );
}

function UserBubble({ text, pending }: { text: string; pending?: string }) {
  const t = useTheme();
  return (
    <View style={[styles.user, { backgroundColor: t.c.raised, borderColor: t.c.lineSoft },
      // E Ink: a black bubble, dashed (not faded) until the log has the message
      t.eink && { borderColor: t.c.border, borderStyle: pending ? "dashed" : "solid" }]} accessibilityLabel={`you: ${text.slice(0, 80)}`}>
      {pending ? <View style={styles.mark} testID={`pending-${pending}`}><PendingIcon state={pending} size={12} /></View> : null}
      <Text style={[styles.body, { color: t.c.foreground }]} selectable>
        {splitUrls(text).map((p, i) => (p.url
          ? <Text key={i} style={{ color: t.c.accent, textDecorationLine: "underline" }} onPress={() => openLink(p.url!)} accessibilityRole="link">{p.text}</Text>
          : p.text))}
      </Text>
    </View>
  );
}

/**
 * The files a reply links to, for the chips under it, chosen as the desktop's copy row does (core's fileLinks: its
 * `[label](path)` links outside code, each once, at most 4), with the path Files opens (relative ones placed there).
 */
export function linkedFiles(text: string): { name: string; path: string; image?: boolean }[] {
  return fileLinks(text).flatMap((f: { name?: string; url: string; image?: boolean }) => {
    const target = linkTarget(f.url);
    return target?.kind === "file" ? [{ name: f.name ?? target.path, path: target.path, ...(f.image ? { image: true } : {}) }] : [];
  });
}

/** A reply's words as markdown, in the theme's font: the chat's, inside a chat. */
function Reply({ text, onFile }: { text: string; onFile?: (p: string) => void }) {
  const t = useTheme();
  const mono = MONO_FONTS[useSettings((s) => s.terminalFont)] ?? t.font.mono;
  const md = useMemo(() => ({
    body: { color: t.c.foreground, fontFamily: t.font.ui, fontSize: 14.5, lineHeight: 22 },
    code_inline: { fontFamily: mono, fontSize: 12.5, backgroundColor: t.c.codeBg, color: t.c.codeFg, borderRadius: 4, paddingHorizontal: 4 },
    code_block: { fontFamily: mono, fontSize: 12, backgroundColor: t.c.canvas, color: t.c.foreground, borderRadius: 8, borderWidth: 1, borderColor: t.c.border, padding: 10, paddingRight: 40 },
    fence: { fontFamily: mono, fontSize: 12, backgroundColor: t.c.canvas, color: t.c.foreground, borderRadius: 8, borderWidth: 1, borderColor: t.c.border, padding: 10, paddingRight: 40 },
    link: { color: t.c.accent },
    heading1: { fontSize: 18, ...t.font.faces.semibold, color: t.c.foreground },
    heading2: { fontSize: 16, ...t.font.faces.semibold, color: t.c.foreground },
    strong: t.font.faces.semibold,
    bullet_list_icon: { color: t.c.idle },
    blockquote: { backgroundColor: t.c.surface, borderLeftColor: t.c.border },
    table: { borderColor: t.c.border }, tr: { borderColor: t.c.border },
  }), [t, mono]);
  return <Markdown style={md as never} rules={REPLY_RULES} markdownit={markdownParser} onLinkPress={(url: string) => openLink(url, onFile)}>{text}</Markdown>;
}

function Assistant({ text, onFile }: { text: string; onFile?: (p: string) => void }) {
  const t = useTheme();
  const files = linkedFiles(text);
  return (
    <View style={styles.assistant}>
      <Reply text={text} onFile={onFile} />
      {files.length > 0 && (
        <View style={styles.files}>
          {files.map((f) => (
            <Pressable key={f.path} onPress={() => onFile?.(f.path)} accessibilityLabel={`open ${f.path}`} style={[styles.file, { backgroundColor: t.c.surface, borderColor: t.c.border }]}>
              <Icon name={f.image ? "image" : "file-text"} size={15} />
              <Text style={{ color: t.c.foreground, fontSize: 12.5 }} numberOfLines={1}>{f.name}</Text>
            </Pressable>
          ))}
        </View>
      )}
    </View>
  );
}

/** One step of an opened group; long thoughts and outputs start folded and can be shown whole. */
function Step({ call: c, thoughtSummary }: { call: any; thoughtSummary: boolean }) {
  const t = useTheme();
  const [open, setOpen] = useState(false);
  const shown = stepText(c, open);
  const toggle = shown.more || (open && stepText(c, false).more);
  const label = c.k === "think" ? stepLabel(c, thoughtSummary) : `${c.t ?? c.k}${c.d ? ` ${c.d}` : ""}`;
  return (
    <View style={[styles.step, { borderLeftColor: t.c.border }]}>
      <Text style={{ color: t.c.foreground, fontSize: 12.5, fontWeight: "500" }} numberOfLines={2}>{label}</Text>
      {/* a thought is prose, a call's output is code */}
      {shown.text ? <Text style={{ color: t.c.idle, fontSize: 11.5, fontFamily: c.k === "think" ? undefined : t.font.mono }}>{shown.text}</Text> : null}
      {toggle && (
        <Pressable onPress={() => setOpen((o) => !o)} accessibilityRole="button" accessibilityLabel={open ? "Show less" : "Show all"} hitSlop={8} style={styles.stepToggle}>
          <Text style={{ color: t.c.accent, fontSize: 12, fontWeight: "500" }}>{open ? "Show less" : shown.hidden ? `${shown.hidden} more lines` : "Show all"}</Text>
        </Pressable>
      )}
    </View>
  );
}

/** A run of tool calls and thoughts as one line ("Ran 2 commands, edited main.js"); tap for the steps. */
function Steps({ calls }: { calls: any[] }) {
  const t = useTheme();
  const program = useContext(ChatProgram);
  const thoughtSummary = program === "perplexity";
  const [open, setOpen] = useState(false);
  const icon = ((KINDS as any)[calls.find((c) => c.k !== "think")?.k]?.icon ?? "brain") as IconName;
  const head = summary(calls);
  const label = thoughtSummary && head === "Thought process" ? "Thought summaries" : head;
  return (
    <View>
      <Pressable onPress={() => setOpen((o) => !o)} accessibilityRole="button" accessibilityLabel={label} style={styles.stepsHead}>
        <Icon name={icon} size={15} />
        <Text style={{ color: t.c.idle, fontSize: 13, flex: 1 }} numberOfLines={1}>{label}</Text>
        <Icon name={open ? "chevron-down" : "chevron-right"} size={14} />
      </Pressable>
      {open && calls.map((c, i) => <Step key={i} call={c} thoughtSummary={thoughtSummary} />)}
    </View>
  );
}

/** "8s", "42s", "3m 05s", "1h 02m" (core's turnDuration, as the desktop). */
export const duration = (secs: number): string => turnDuration(secs);

/**
 * The line under an agent's reply, as the desktop's copy row: the button that copies the reply, whatever else acts on it
 * (`children`), then the turn's numbers, each with its icon: time, output tokens, tokens per second. It's as tall as the
 * working line, whose place it takes when the turn ends.
 */
export function ReplyLine({ row, children }: { row: { text: string; stats?: { secs: number | null; out: number; tps: number | null } }; children?: ReactNode }) {
  const t = useTheme();
  const s = row.stats;
  const parts: { icon: IconName; text: string }[] = [];
  if (s?.secs != null) parts.push({ icon: "clock", text: duration(s.secs) });
  if (s?.out) parts.push({ icon: "coins", text: `${tokens(s.out)} tokens` });
  if (s?.tps) parts.push({ icon: "circle-gauge", text: `${Math.round(s.tps)}tk/s` });
  return (
    <View style={styles.replyLine} testID="reply-line">
      <CopyButton text={row.text} label="Copy reply" />
      {children}
      {parts.length > 0 && (
        <View style={styles.stats} accessibilityLabel={`turn ${parts.map((p) => p.text).join(", ")}`}>
          {parts.map((p) => (
            <View key={p.icon} style={styles.stat}>
              <Icon name={p.icon} size={12} color={t.c.dim} />
              <Text style={[styles.statText, { color: t.c.dim }]}>{p.text}</Text>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

/** The working line's height, and a reply line's, which takes its place when the turn ends. */
const STATUS_HEIGHT = 28;

const styles = StyleSheet.create({
  sent: { alignItems: "flex-end", gap: 8, marginVertical: 6 },
  thumbs: { flexDirection: "row", flexWrap: "wrap", justifyContent: "flex-end", gap: 8, maxWidth: "86%" },
  thumb: { width: 120, height: 120, borderRadius: 12, borderWidth: 1, overflow: "hidden" },
  imgChip: { flexDirection: "row", alignItems: "center", gap: 6, height: 32, paddingHorizontal: 10, borderRadius: 8 },
  viewer: { flex: 1, backgroundColor: "#000e", justifyContent: "center" },
  full: { width: "100%", height: "100%" },
  user: { alignSelf: "flex-end", maxWidth: "86%", borderRadius: 18, borderBottomRightRadius: 6, borderWidth: 1, paddingVertical: 10, paddingHorizontal: 14, marginVertical: 6 },
  body: { fontSize: 14.5, lineHeight: 21 },
  assistant: { marginVertical: 4 },
  files: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 4 },
  file: { flexDirection: "row", alignItems: "center", gap: 6, height: 32, paddingHorizontal: 12, borderRadius: 10, borderWidth: 1, maxWidth: "100%" },
  stepsHead: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 6 },
  step: { borderLeftWidth: 1, marginLeft: 7, paddingLeft: 12, paddingVertical: 4, gap: 2 },
  stepToggle: { alignSelf: "flex-start", marginTop: 4 },
  from: { alignItems: "flex-start", gap: 4, marginVertical: 6 },
  fromHead: { flexDirection: "row", alignItems: "center", gap: 5, maxWidth: "86%" },
  fromBubble: { maxWidth: "86%", borderRadius: 18, borderBottomLeftRadius: 6, borderWidth: 1, paddingVertical: 10, paddingHorizontal: 14 },
  // outlined as another agent's message is (it isn't the person's either), but centred: it's hc's, about a terminal
  notice: { alignSelf: "center", flexDirection: "row", alignItems: "center", gap: 6, maxWidth: "86%", paddingVertical: 6, paddingHorizontal: 12, marginVertical: 6, borderWidth: 1, borderRadius: 14 },
  compact: { flexDirection: "row", alignItems: "center", gap: 10, marginVertical: 10 },
  compactRule: { flex: 1, height: StyleSheet.hairlineWidth },
  compactPill: { flexDirection: "row", alignItems: "center", gap: 6, maxWidth: "82%", paddingVertical: 4, paddingHorizontal: 10, borderWidth: 1, borderRadius: 12 },
  faded: { opacity: 0.6 },
  // beside the bubble, at its left: it takes no room of its own
  mark: { position: "absolute", right: "100%", bottom: 12, marginRight: 8 },
  status: { flexDirection: "row", alignItems: "center", gap: 8, minHeight: STATUS_HEIGHT },
  // the spark takes the sending spinner's place, so the words stay put; the orb is centred there, with more room after
  spark: { width: 15, alignItems: "center" },
  sparkText: { fontSize: 15, lineHeight: 20 },
  withOrb: { gap: 10 },
  orb: { width: 20, height: 20, marginLeft: -2, alignItems: "center", justifyContent: "center" },
  // pulled left so the copy icon, centred in its button, starts where the reply's words do
  replyLine: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: 8, minHeight: STATUS_HEIGHT, marginLeft: -7 },
  codeCopy: { position: "absolute", top: 5, right: 5 },
  stats: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 12 },
  stat: { flexDirection: "row", alignItems: "center", gap: 5 },
  statText: { fontSize: 11.5 },
});
