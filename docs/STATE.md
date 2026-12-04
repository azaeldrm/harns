# harns — repository state

_Generated 2026-12-04 at the end of effort 0.1.6 (branch `feature/v0.1.6-hermes-container`). Standing rules and gotchas live in
`AGENTS.md` (root, `app/`, `harns-layout/`); this file only describes what exists._

## What exists

- **`app/`**: harns for Android, an Expo app that links to each homelab machine's herdr-core (`hc connect` over
  SSH via Tailscale) and shows every agent as a tree, with native chat, a live terminal, needs-you notifications, past
  sessions, usage, files, settings and voice input (Whisper on the phone's GPU, or Hex). Claude Code, Codex, Pi,
  OpenCode and Hermes Agent chats. Signed release APK built locally; not on any store.
- **`harns-layout/`**: the herdr desktop layouts and mods (harns, herdr-chat, agent-chat, markdown-files), moved here
  with full history from `azaeldrm/harns-layout`. Since the move its reply box holds only text, and its `/` menu lists
  each harness's commands as well as its skills.
- **`core/`**: code both share — the hc client, pure model, session readers (Python, run on the machine), probes,
  icons, orb engine, theme tokens.
- **`dev/`, `scripts/`**: emulator-only helpers (test sshd container, SSH forwarder, debug key setup) and the root test
  runner.

## Latest effort: 0.1.6 — Hermes chats read incrementally

Detail: `Knowledge Base/harns/0.1.6/` (SPEC, TASKS); backlog Story 1 in `.kb/BACKLOG.md`.

- **Investigation:** on homelab, Hermes in a Docker container works end to end (docker access, the container's home
  through its mount, hc's program detection, the app's own reader); the earlier "doesn't load" was 0.1.5's `NEED|screen`
  bug. What remained was slowness: the Hermes reader started over every read, re-sending 437 KB every 1.5 s.
- **Fix:** `read_rows` (`core/readers/common.py`), the database counterpart of `read_tail`: `OFFSET` is the last row id
  given and `HINT` a CRC-32 fingerprint of the rows given, so only new rows go out (198 bytes per idle read) and an
  edited, compacted or rewound row starts over. One SQLite snapshot per read, capped at the newest id.
- **Review follow-up (bef7123):** duplicate rows on a mid-read write, fingerprint gaps (reasoning, tokens), double scan.
- **Verification:** 22 Hermes reader checks; all suites pass; measured on homelab.
- **Known gaps (`.kb/BACKLOG.md`):** 1a local home hides container homes, 1b two terminals and `/new`, 1c OpenCode still
  re-sends everything; the compressed reader has ~76 characters of its Windows budget left.

## Previous efforts

- **0.1.5 — voice in the chat, Hermes chat** (`Knowledge Base/harns/0.1.5/`, PR #75): a composer mic with Whisper
  large-v3-turbo Q8_0 on the phone's GPU (OpenCL, CPU fallback; ~3–5 s per clip, low GPU priority) or Hex; the mic
  slides beside send with text; Settings › Voice input and Context bar; Hermes Agent sessions as a harness (reader,
  adapter, past, usage); the app answers `NEED|screen`. Older efforts (0.1.0–0.1.3): their KB folders and git history.

Earlier harns-layout work: its git history (PRs up to #70) in `harns-layout/`.

## Structure

```
AGENTS.md, CLAUDE.md, README.md, package.json   npm workspaces core, harns-layout, app; `npm test` → scripts/test-all.mjs
app/
  app.json, eas.json, plugins/                  with-gradle-memory.js, with-release-signing.js, with-share-target.js
  src/app/                                      Expo Router screens (below); `_layout.tsx` hands the native splash to `ui/motion/Splash.tsx`
  src/services/                                 links, machine-service, connect, reading, attach, launch, new-agent,
                                                needs-you, watcher, past-*, usage*, files, uploads, answer, send, session-key,
                                                share, attach-files, sent-images, queue, commands (skills/commands menu),
                                                voice (engine choice, hints, recording), voice-bench
  src/stores/                                   Zustand: machines, terminals, sessions, past, usage, attachments, settings, ui
  src/storage/                                  SQLite (schema.ts, db.ts), MMKV backing, kept lists
  src/ui/                                       theme, components, chat/, terminal/, tree/, usage/, motion/, screens/
  src/dev/                                      debug-only: endpoint map, trace ring, diagnostics/gallery support
  modules/harns-ssh/                            Kotlin: SshCore (+ jvm/ tests), WatcherService, Notifications, Tailnet
  modules/harns-share/                          Kotlin: share-intent intake (copies shared content URIs to cache)
  modules/harns-terminal/                       vendored Termux emulator/view, HarnsTerminalView (+ jvm/ tests)
  modules/harns-voice/                          Kotlin (Recorder, ModelStore, ModelPin, Whisper Engine, benchmark) + C++ JNI,
                                                CMake building transcribe.cpp (CPU and OpenCL libraries), patches, NOTICE
  e2e/                                          agent-device flows: smoke, gallery, ssh-diagnostics, bootstrap-container,
                                                connect-container, connect-debug, tree, terminal, new-agent, files, watcher,
                                                past, usage, settings, reduced-motion, perf-tree, release-smoke,
                                                composer, open-standin
  scripts/                                      cloud-validate.sh, cloud-log.mjs, release-check.sh, same-screen.mjs, gen-icons.mjs,
                                                make-icons.mjs (launcher, splash and notification PNGs from the logo)
core/
  hc/                                           connection.js (framed JSON-RPC + streams), frames.js, hc-schema.json, generated types
  model/                                        agents, terminals, watcher, usage, orb-*, agent-menu, context-use, time, chat/
                                                (skills menu, pending, hc-notes, links, session-line …), sidebar/,
                                                harnesses/ (adapters + builtin-commands.js)
  readers/, scripts/, probes/, bundles/         session readers and their generated compressed bundles
  icons/, orbs/, tokens/                        one icon set, thinking-orbs engine, theme tokens
  tests/
harns-layout/                                   layouts/, mods/, src/, scripts/ (package.py, install.py), tests/, demo/, docs/
dev/test-sshd/                                  throwaway sshd + hc container (127.0.0.1:2222), fake/claude stand-in agent
scripts/                                        dev-forward.{sh,mjs}, dev-authorize-key.sh, test-all.mjs
docs/STATE.md                                   this file
```

No `docs/<version>/` archive exists; planning docs live in the Knowledge Base (`.kb`, gitignored link): `BACKLOG.md`,
`0.1.0/`, `0.1.5/`, `0.1.6/`.

## Data (app, on the phone)

SQLite `harns.db`, forward-only migrations by `PRAGMA user_version` (`app/src/storage/schema.ts`, version 2):

| Table | Key | Holds |
|---|---|---|
| `transcripts` | machine_id, session_key | read position per session (path, offset, leaf, meta) |
| `transcript_entries` | machine_id, session_key, seq | cached transcript entries (kind, role, phase, call_id, body, images) |
| `past_sessions` | machine_id, harness, id | past session list (title, cwd, path, start/at, parent_key) |
| `past_sessions_fts` | fts5 (`key` unindexed) | offline search over title, cwd, machine, harness |
| `usage_days` | machine_id, day, harness | token usage per day (fresh, cached) |
| `machine_snapshots` | machine_id | last terminals/stats JSON for instant display |

MMKV: `settings` (interface and terminal fonts, `voiceInput`, `voiceEngine`, `contextBar`; no scene settings since the
backgrounds were removed), `voice-bench.rows` (benchmark rows), `queue` (queued messages, 24 h), `past.links` (sub-agent links), `past.meta` (per-machine read time), drafts, machines. The transcript
cache keys sessions per machine as `address@created`; live views use `machine/address@created`.

Voice files: the model `noBackupFilesDir/whisper-large-v3-turbo-q8_0.gguf` (886 MB, downloaded from Settings), compiled
GPU kernels in `cacheDir/opencl-kernels`.

## Interfaces

**hc methods used** (JSON-RPC over `hc connect`): `machine.exec` (readers, past, usage, files, git), `terminal.run`,
`.get`, `.list`, `.read`, `.send`, `.keys`, `.interrupt`, `.label`, `.put` (uploads), `.kill`, `.rm`, `file.read`,
`server.status`; streams `terminal.attach` and `events.subscribe`.

**Routes** (`app/src/app/`): tabs `index` (tree), `past`, `settings`; `agent/[machine]/[address]` (chat /
terminal); sheets `new`, `attach`, `files`, `agent-actions`, `machine-card`, `usage` (form sheet from the usage strip); `connect`;
`voice-benchmark` (no longer linked from Settings); debug-only `dev/diagnostics`, `dev/gallery`.

**Session reader modes** (`core/readers/`, run through `machine.exec`): a session read (`--offset`, `--known`, `--peers`,
`--screen` … → `PATH`, `OFFSET`, entries, or `NEED|screen` when the screen must decide); the menu (`--skills`,
`--commands` → `S|`, `C|` and `W|` lines); `--daemon` (Codex app-server requests).

**Native module `harns-ssh`:** `isTailscaleUp`, `ensureKey`, `probeHostKey`, `bootstrap`, `openLink`, `write`, `close`,
`startWatcher`, `updateWatcher`, `stopWatcher`, `isWatching`, `notify`, `clearNotification`,
`isIgnoringBatteryOptimizations`, `requestIgnoreBatteryOptimizations`, `debugScanDataDir` (debuggable builds only);
events `onData`, `onClosed`, `onWatcherStopped`, `onNotificationAction`. **`harns-terminal`:** `HarnsTerminalView`
(`feed`, `onInput`, `onResize`). **`harns-share`:** `take` (pending shared files and text), event `onShare`.
**`harns-voice`:** `modelState`, `downloadModel`, `deleteModel`, `start`, `stop(hints)`, `cancel`, `transcribeFile`,
`answerer`, `listen` (Hex/RecognizerIntent), benchmark functions; events `onLevel`, `onDownload`, `onBenchmarkModels`.

## Tech stack

Expo SDK 58.1, React Native 0.88.1, React 19.3.0 (New Architecture), Expo Router 58, Zustand 5, react-native-mmkv 4,
expo-sqlite 58, Reanimated 4.7.1 + Worklets 0.13, Skia 2.14, react-native-svg 15.16, expo-notifications,
expo-splash-screen, expo-haptics,
expo-image-picker / document-picker / image-manipulator / file-system / clipboard, react-native-markdown-display.
Native: Kotlin, ConnectBot sshlib 2.2.51, vendored Termux terminal-emulator/view (Apache-2.0), transcribe.cpp + ggml
(MIT; CPU and OpenCL backends, built with NDK 27 and CMake 3.22.1), Whisper large-v3-turbo Q8_0 (MIT, downloaded). Tests: Jest (app),
`node --test` (core, harns-layout), JUnit 5 (JVM modules), agent-device flows on Expo cloud emulators. Build ids:
release `bf5fe8aa-4698-463b-b3cc-16e05fd61503`, dev client `5643abcf-1681-4309-893a-aede7316d792`. minSdk 31, app id
`dev.azaeldrm.harns`.
