import { mkdtempSync, mkdirSync, writeFileSync, readdirSync, rmSync, readFileSync } from "fs";
import { tmpdir } from "os";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import { spawnSync } from "child_process";
import { stage, MOD } from "./stage.mjs";
import { readerFromFile, readerProgram } from "../layouts/harns/mods/agent-chat/model/session.js";
import { termKey, matchLinks, noteLinks, keepListing } from "../layouts/harns/mods/machine-sidebar/past-sessions.js";
import { sessionKey } from "../layouts/harns/mods/agent-chat/session-key.js";

let failed = 0;
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : `: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`}`);
  if (!ok) failed++;
};

const s = stage();
try {
  const { screenFromRows } = await s.load("terminal.js");
  const cells = text => [...text].map(ch => ({ text: ch === " " ? "" : ch, wide: false }));
  const mockRead = (_addr, from, count) => {
    const all = [
      { cells: cells("line 1   "), wrapped: false },
      { cells: cells("wrapped-"), wrapped: true },
      { cells: cells("end   "), wrapped: false },
    ];
    return { total: all.length, rows: all.slice(from, from + count) };
  };
  check("screenFromRows joins wrapped rows and trims trailing spaces", screenFromRows("t1", 10, mockRead), "line 1\nwrapped-end");
  check("screenFromRows returns null when no attached view", screenFromRows("t1", 10, () => null), null);
  check("screenFromRows returns null when lines exceed herdr window", screenFromRows("t1", 120, mockRead), null);
  check("screenFromRows returns null when readRows is missing", screenFromRows("t1", 10, undefined), null);
} finally {
  s.cleanup();
}

const t = { address: "homelab/t7", created_ms: 1700000000000, cwd: "/work", parent: "homelab/t1", state: "live" };
const parent = { address: "homelab/t1", created_ms: 1699999000000, cwd: "/work", state: "live" };
check("termKey matches sessionKey (@ separator)", termKey(t), sessionKey(null, t.address, t.created_ms));
const links = noteLinks(null, [parent, t], t.created_ms + 1000);
const kept = keepListing(null, "homelab", [], t.created_ms + 1000);
const matchedAt = matchLinks(links, kept, { [sessionKey(null, t.address, t.created_ms)]: { path: "/logs/s1.jsonl" } });
check("matchLinks resolves herdr-chat.paths keyed with @", matchedAt?.[termKey(t)]?.path, "/logs/s1.jsonl");
const legacyLinks = { "homelab/t7:1700000000000": { m: "homelab", cwd: "/work", created: 1700000000000, parent: null } };
const matchedLegacy = matchLinks(legacyLinks, kept, { "homelab/t7@1700000000000": { path: "/logs/legacy.jsonl" } });
check("matchLinks still matches legacy colon-keyed links against @ herdr-chat.paths", matchedLegacy?.["homelab/t7:1700000000000"]?.path, "/logs/legacy.jsonl");

const here = dirname(fileURLToPath(import.meta.url));
const readers = join(MOD, "readers");
const order = JSON.parse(readFileSync(join(readers, "manifest.json"), "utf8"));
const joined = order.map(f => readFileSync(join(readers, f), "utf8")).join("\n");
const pyTmp = mkdtempSync(join(tmpdir(), "harns-pyc-test-"));
try {
  const file = join(pyTmp, "read_session_test.py");
  writeFileSync(file, joined, "utf8");
  const boot = readerProgram(readerFromFile(Buffer.from(file, "utf8").toString("base64"), "read_session_test"));
  const py = process.platform === "win32" ? "python" : "python3";
  const r1 = spawnSync(py, ["-c", boot, "--app", "none"], { encoding: "utf8", cwd: here });
  check("readerFromFile runs cleanly via SourceFileLoader", r1.status === 0 && r1.stdout.includes("NOTE|"), true);
  const pycache = join(pyTmp, "__pycache__");
  mkdirSync(pycache, { recursive: true });
  const pycs = readdirSync(pycache).filter(f => f.startsWith("read_session_test.") && f.endsWith(".pyc"));
  check("readerFromFile writes a reusable .pyc bytecode cache", pycs.length > 0, true);
} finally {
  rmSync(pyTmp, { recursive: true, force: true });
}

process.exit(failed ? 1 : 0);
