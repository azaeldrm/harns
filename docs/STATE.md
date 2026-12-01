# harns — repository state

_Generated 2026-11-30 at the end of effort 0.1.0 (branch `feature/v0.1.0-android-app`). Standing rules and gotchas live in
`AGENTS.md` (root, `app/`, `harns-layout/`); this file only describes what exists._

## What exists

- **`app/`**: harns for Android (0.1.0), an Expo app that links to each homelab machine's herdr-core (`hc connect` over
  SSH via Tailscale) and shows every agent as a tree, with native chat, a live terminal, needs-you notifications, past
  sessions, usage, files and settings. Signed release APK built locally; not on any store.
- **`harns-layout/`**: the herdr desktop layouts and mods (harns, herdr-chat, agent-chat, markdown-files), moved here
  with full history from `azaeldrm/harns-layout`; behaviour unchanged.
- **`core/`**: code both share — the hc client, pure model, session readers (Python, run on the machine), probes,
  icons, orb engine, theme tokens.
- **`dev/`, `scripts/`**: emulator-only helpers (test sshd container, SSH forwarder, debug key setup) and the root test
  runner.

## Latest effort: 0.1.0 — the Android app and the monorepo

Detail: `Knowledge Base/harns/0.1.0/` (STORY, SPEC, TASKS) and the branch history.

- **Restructure:** harns-layout imported as a subtree; shared files moved to `core/` and copied into each mod by
  `package.py`; a test forbids duplicates between `harns-layout/src` and `core/`. GitHub's `main` (4b20b0d) joined with
  an "ours" merge so the PR into the existing repo needs no force-push. The repo is reused and renamed
  `harns-layout` → `harns` (no new repo, nothing archived).
- **App:** Steps 0–17 per TASKS — connection (password once, then a pinned host key and the phone's own ed25519 key),
  tree, chat with the bundled readers, Termux terminal, new agent, attach/files, watcher + notifications, past, usage,
  settings, motion with reduced-motion support.
- **Bugs the cloud runs found (fixed):** agents not starting (no login PATH, `~` cwd), RESIZE sent as u32, the watched
  link closing after 60 s in the background, a new agent opening as Terminal, Files reading before the link, the orb's
  frame index after a state change, debug paths in the release bundle.
- **Review follow-up (Step 19, c721d39):** 17 findings fixed with regression tests — stream frames dropped when they
  shared a chunk with the open reply, mismatched session keys between chat and Past, terminal paste bypassing bracketed
  paste, reconnect leaks/overlap, several state races (transcript cache, Past merge, stale needs-you, watcher cap,
  question card, composer), unbounded stderr and an unbounded `run()`, minSdk raised to 31, a notification fallback for
  Android 12+, release builds refusing the debug key.
- **Owner requests after sign-off (Steps 20–21):** an Interface font setting applied app-wide (a themed Text that maps
  weights to font files); sharing files and photos into harns from any app (Android share target → a sheet of active
  sessions); image previews and clickable links in chat, as on the desktop; the composer as one card with icon buttons
  (attach, effort bolt that cycles levels, the mode's icon, a context heart that drains, send; each tap names its new
  value) and long-press send to queue a message for after the turn; the chat header's ⋯ menu (Files, Changes, Pull
  request). The desktop layout's reply box likewise holds only text, with send ending the row beneath it.
- **Verification:** core 44, app 279 (319 after Steps 20–21), harns-layout 34 unit tests; 16 integration tests against real hc on
  homelab-compute; harns-ssh 29 and harns-terminal 5 JVM tests; all 16 cloud-emulator flows (run 23) and a release smoke
  (run 24) pass; the composer controls and queue checked against a stand-in Claude Code (`dev/test-sshd/fake/claude`).
  645 of 1200 budgeted cloud minutes used.
- **Known gaps carried forward:** lock-screen unlock, One UI background behaviour, the notification fallback and
  device performance were waived by the owner (expected to work, not checked on the S24). The desktop reply-box change
  is unit-tested but not yet seen on the desktop. Answering a prompt is two hc calls (no conditional
  send), so another client can answer in between. harns-layout's prompt parser doesn't read Claude Code's "trust this
  folder" prompt (the card shows the message without options).

Earlier harns-layout work: its git history (PRs up to #70) in `harns-layout/`.

## Structure

```
AGENTS.md, CLAUDE.md, README.md, package.json   npm workspaces core, harns-layout, app; `npm test` → scripts/test-all.mjs
app/
  app.json, eas.json, plugins/                  with-gradle-memory.js, with-release-signing.js, with-share-target.js
  src/app/                                      Expo Router screens (below)
  src/services/                                 links, machine-service, connect, reading, attach, launch, new-agent,
                                                needs-you, watcher, past-*, usage*, files, uploads, answer, send, session-key,
                                                share, attach-files, sent-images, queue
  src/stores/                                   Zustand: machines, terminals, sessions, past, usage, attachments, settings, ui
  src/storage/                                  SQLite (schema.ts, db.ts), MMKV backing, kept lists
  src/ui/                                       theme, components, chat/, terminal/, tree/, usage/, motion/, screens/
  src/dev/                                      debug-only: endpoint map, trace ring, diagnostics/gallery support
  modules/harns-ssh/                            Kotlin: SshCore (+ jvm/ tests), WatcherService, Notifications, Tailnet
  modules/harns-share/                          Kotlin: share-intent intake (copies shared content URIs to cache)
  modules/harns-terminal/                       vendored Termux emulator/view, HarnsTerminalView (+ jvm/ tests)
  e2e/                                          agent-device flows: smoke, gallery, ssh-diagnostics, bootstrap-container,
                                                connect-container, connect-debug, tree, terminal, new-agent, files, watcher,
                                                past, usage, settings, reduced-motion, perf-tree, release-smoke,
                                                composer, open-standin
  scripts/                                      cloud-validate.sh, cloud-log.mjs, release-check.sh, same-screen.mjs, gen-icons.mjs
core/
  hc/                                           connection.js (framed JSON-RPC + streams), frames.js, hc-schema.json, generated types
  model/                                        agents, terminals, watcher, usage, orb-*, chat/, sidebar/, harnesses/ …
  readers/, scripts/, probes/, bundles/         session readers and their generated compressed bundles
  icons/, orbs/, tokens/                        one icon set, thinking-orbs engine, theme tokens
  tests/
harns-layout/                                   layouts/, mods/, src/, scripts/ (package.py, install.py), tests/, demo/, docs/
dev/test-sshd/                                  throwaway sshd + hc container (127.0.0.1:2222), fake/claude stand-in agent
scripts/                                        dev-forward.{sh,mjs}, dev-authorize-key.sh, test-all.mjs
docs/STATE.md                                   this file
```

No `docs/<version>/` archive exists yet; 0.1.0's planning docs live in the Knowledge Base.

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

MMKV: `settings` (incl. interface font), `queue` (queued messages, 24 h), `past.links` (sub-agent links), `past.meta` (per-machine read time), drafts, machines. The transcript
cache keys sessions per machine as `address@created`; live views use `machine/address@created`.

## Interfaces

**hc methods used** (JSON-RPC over `hc connect`): `machine.exec` (readers, past, usage, files, git), `terminal.run`,
`.get`, `.list`, `.read`, `.send`, `.keys`, `.interrupt`, `.label`, `.put` (uploads), `.kill`, `.rm`, `file.read`,
`server.status`; streams `terminal.attach` and `events.subscribe`.

**Routes** (`app/src/app/`): tabs `index` (tree), `past`, `usage`, `settings`; `agent/[machine]/[address]` (chat /
terminal); sheets `new`, `attach`, `files`, `agent-actions`, `machine-card`; `connect`; debug-only `dev/diagnostics`,
`dev/gallery`.

**Native module `harns-ssh`:** `isTailscaleUp`, `ensureKey`, `probeHostKey`, `bootstrap`, `openLink`, `write`, `close`,
`startWatcher`, `updateWatcher`, `stopWatcher`, `isWatching`, `notify`, `clearNotification`,
`isIgnoringBatteryOptimizations`, `requestIgnoreBatteryOptimizations`, `debugScanDataDir` (debuggable builds only);
events `onData`, `onClosed`, `onWatcherStopped`, `onNotificationAction`. **`harns-terminal`:** `HarnsTerminalView`
(`feed`, `onInput`, `onResize`). **`harns-share`:** `take` (pending shared files and text), event `onShare`.

## Tech stack

Expo SDK 58.1, React Native 0.88.1, React 19.3.0 (New Architecture), Expo Router 58, Zustand 5, react-native-mmkv 4,
expo-sqlite 58, Reanimated 4.7.1 + Worklets 0.13, Skia 2.14, react-native-svg 15.16, expo-notifications,
expo-image-picker / document-picker / image-manipulator / file-system / clipboard, react-native-markdown-display.
Native: Kotlin, ConnectBot sshlib 2.2.51, vendored Termux terminal-emulator/view (Apache-2.0). Tests: Jest (app),
`node --test` (core, harns-layout), JUnit 5 (JVM modules), agent-device flows on Expo cloud emulators. Build ids:
release `bf5fe8aa-4698-463b-b3cc-16e05fd61503`, dev client `5643abcf-1681-4309-893a-aede7316d792`. minSdk 31, app id
`dev.azaeldrm.harns`.
