import { File } from "expo-file-system";
import { router } from "expo-router";
import { AppState } from "react-native";
import { HarnsShare, type Shared, type SharedFile } from "harns-share";
import { agentView } from "@harns/core/model/agents.js";
import { attachFile, prepareImage } from "@/services/attach-files";
import { currentSessionKey } from "@/services/session-key";
import type { TerminalsState } from "@/services/machine-service";
import { useAttachments } from "@/stores/attachments";
import { useShare } from "@/stores/share";
import { useUi } from "@/stores/ui";

/** An agent a share can go to. */
export type ShareTarget = { machine: string; machineName: string; address: string; title: string; folder: string; state: string; program: string };

/**
 * The agents a share can go to, across machines: the one last opened first (it's usually where the share is meant to
 * go), then agents that need you or are working, then the rest, newest first. Plain terminals aren't offered.
 */
export function shareTargets(machines: { id: string; name: string }[], byMachine: Record<string, TerminalsState | undefined>, selected?: string): ShareTarget[] {
  const out: (ShareTarget & { rank: number; created: number })[] = [];
  for (const m of machines) {
    for (const term of Object.values(byMachine[m.id]?.terminals ?? {})) {
      const v = agentView(term);
      if (!v.program) continue;
      const key = `${m.id}/${v.address}`;
      const rank = key === selected ? 0 : v.state === "blocked" || v.state === "working" ? 1 : 2;
      out.push({ machine: m.id, machineName: m.name, address: v.address, title: v.title, folder: v.folder, state: v.state, program: v.program, rank, created: v.createdMs });
    }
  }
  return out.sort((a, b) => a.rank - b.rank || b.created - a.created).map(({ rank: _, created: __, ...t }) => t);
}

/** What a share holds, in a few words: "photo.jpg", "3 files", "2 files and text", "text". */
export function shareSummary(s: Shared): string {
  const n = s.files.length;
  const files = n === 1 ? s.files[0].name : n > 1 ? `${n} files` : "";
  return [files, s.text ? "text" : ""].filter(Boolean).join(" and ");
}

const isImage = (f: SharedFile) => (f.mime ?? "").startsWith("image/") || /\.(png|jpe?g|webp|gif|heic)$/i.test(f.name);
const discard = (s: Shared) => s.files.forEach((f) => { try { if (f.uri) new File(f.uri).delete(); } catch { /* cache, cleared by Android anyway */ } });

/**
 * Sends the share to `target`: opens that agent, puts any text into its message, and sends each file beside it with
 * hc put (shown above the composer, a failed or oversized one marked "not sent"). The cached copies are deleted after.
 */
export async function deliverShare(s: Shared, target: { machine: string; address: string }): Promise<void> {
  const { machine, address } = target;
  useUi.getState().select(`${machine}/${address}`);
  // this session's paste and attachments (not the next program's, should the address be reused)
  router.push({ pathname: "/agent/[machine]/[address]", params: { machine, address } });
  const key = currentSessionKey(machine, address);
  if (!key) return;
  if (s.text) useAttachments.getState().setPaste(key, s.text);
  for (const f of s.files) {
    if (!f.uri || f.error) {
      useAttachments.getState().add(key, { name: f.name, uploading: false, error: f.error === "too large" ? "over 25 MB" : (f.error ?? "unreadable") });
      continue;
    }
    try {
      const picked = isImage(f)
        ? await prepareImage(f.uri, f.name, { bytes: f.bytes ?? 0 })
        : { name: f.name, base64: await new File(f.uri).base64(), bytes: f.bytes ?? 0, isImage: false };
      await attachFile(machine, address, picked);
    } catch (e) {
      useAttachments.getState().add(key, { name: f.name, uploading: false, error: (e as Error).message });
    }
  }
  discard(s);
}

/** Drops the waiting share (Cancel), deleting its cached copies. */
export function cancelShare(): void {
  const s = useShare.getState().pending;
  if (s) discard(s);
  useShare.getState().set(null);
}

/** Picks up shares: one that launched the app, then each that arrives while it runs (or when it comes back). */
export function startShareIntake(): () => void {
  const check = () => {
    HarnsShare.take().then((s) => {
      if (!s) return;
      const before = useShare.getState().pending;
      if (before) discard(before); // a newer share replaces one still waiting
      useShare.getState().set(s);
    }).catch(() => {});
  };
  check();
  const a = HarnsShare.addListener("onShare", check);
  const b = AppState.addEventListener("change", (st) => { if (st === "active") check(); });
  return () => { a.remove(); b.remove(); };
}
