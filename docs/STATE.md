# harns — repository state

_Generated 2026-12-04 at the end of effort 0.1.5 (branch `feature/v0.1.5-whisper-voice`). Standing rules and gotchas live in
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

## Latest effort: 0.1.5 — voice in the chat, Hermes chat

Detail: `Knowledge Base/harns/0.1.5/` (SPEC, TASKS; no STORY, the effort grew from owner requests) and the branch history.
The branch also carries the unmerged 0.1.4 Hermes chat work.

- **Hermes chat:** a session reader for Hermes's `state.db` (machine or container mount), adapter, past sessions,
  usage, built-in commands (container-only ones hidden via `W|container`). The app now answers the reader's
  `NEED|screen` (chats stuck on "Finding this … conversation" with two agents of one program).
- **Voice:** a composer mic. Default: harns records in the box and Whisper large-v3-turbo Q8_0 (transcribe.cpp,
  pinned, patched) transcribes on the phone with hints from the conversation; Hex or Android's speech app as the other
  engine. Text lands at the cursor and never sends itself. The mic sits in send's slot when empty, slides beside send
  with text, sits beside Stop while working.
- **GPU path, root causes found on the S24 Ultra:** OpenCL load crash (chunked Q8_0 uploads), a 67 MB embedding copy per
  decoder step (Q8 lookups on the CPU), decoder attention blocked by a guard for an older compiler, and a wrong first
  word from Adreno's multi-row softmax that only showed with timestamps off (the app's setting). Result: 2.9–4.7 s per
  clip vs ~15–19 s on the CPU; low GPU priority (`cl_qcom_priority_hint`) keeps the UI smooth (12% → 0.3% janky frames).
- **Rejected:** fitting Whisper's window to the clip (repetitions), Vulkan (driver crash), F16/Q4 models (slower),
  decoder on the CPU (garbage), the NPU (proprietary SDK).
- **Also:** Settings › Context bar (ring filling with use, or the health bar's heart; tree bars follow), Hermes Agent's
  own mark, Settings shows the build's commit, a voice benchmark (engines kept in code, no longer reachable).
- **Review follow-up (0e93542):** 8 of 12 findings fixed — dictation start races, a late cancel, the GPU guard limited to
  compiler E031.45+, OpenCL settings applied before first load, a model-status recursion, benchmark seeding, escaped
  SQLite URIs.
- **Verification:** app 472 Jest tests, core and harns-layout suites, 17 Kotlin unit tests; on-device runs over adb
  (`transcribe-bench` with the app's parameters, frame stats with `dumpsys gfxinfo`).
- **Known gaps carried forward (`.kb/BACKLOG.md`):** Hermes in a container on homelab still doesn't load (Story 1, with
  1a local-home vs container and 1b peers `/new`); no CPU retry after a GPU transcription failure (2a); benchmark code
  to remove (2b).

## Previous efforts

- **0.1.1–0.1.3** (PRs #72–#74, no KB folders): notifications whenever that agent's chat isn't open; Yes/No on needs-you
  notifications for boxed menus (Hermes approvals); the agent drawer, ⋯ menu and copying replies.
- **0.1.0 — the Android app and the monorepo** (`Knowledge Base/harns/0.1.0/`): harns-layout imported as a subtree with
  shared code in `core/`; the app (connection with pinned host keys, tree, chat, Termux terminal, new agent,
  attach/files, watcher and notifications, past, usage, settings); review follow-ups c721d39 and fc9f8a9. Older detail:
  the KB folder and git history.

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
`0.1.0/`, `0.1.5/`.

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
