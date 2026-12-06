# AGENTS.md

One repository for harns: the Android app, the herdr desktop layouts, and what they share. Each workspace has its own
guide: `app/AGENTS.md` (Expo rules) and `harns-layout/AGENTS.md` (layouts, mods, herdr.dev listings).

## Structure

| Folder | What it is |
|---|---|
| `app/` | harns for Android: Expo SDK 58, RN 0.88 (New Architecture), Expo Router, Zustand, MMKV, expo-sqlite, Reanimated 4 + Skia |
| `app/modules/harns-ssh/` | Local Expo module (Kotlin): SSH over ConnectBot sshlib, host-key pinning, `WatcherService`, notifications. `jvm/` builds its core (`SshCore`) for JVM tests |
| `app/modules/harns-terminal/` | Local Expo module: vendored Termux `terminal-emulator` + `terminal-view` (Apache-2.0 only, never `termux-shared`), fed by hc's attach stream |
| `app/modules/harns-voice/` | Local Expo module: dictation on the phone (Whisper large-v3-turbo Q8_0 through transcribe.cpp, JNI in `src/main/cpp/`; GPU via OpenCL with a CPU fallback; recorder, pinned model download) or by Hex/Android's speech app. Notices in its `NOTICE` |
| `app/e2e/` | agent-device flows for the Expo cloud emulator (`app/scripts/cloud-validate.sh`) |
| `core/` | Shared by app and layout: hc protocol (`core/hc/`), pure model (`core/model/`), session readers, probes, icons, orb engine, tokens |
| `harns-layout/` | The harns and herdr-chat layouts and mods; herdr.dev indexes this repo (topic `herdr-layout`), so `main` stays releasable |
| `dev/test-sshd/`, `scripts/dev-*` | Emulator-only helpers: a throwaway sshd + hc container, the SSH forwarder (localhost:2201–2203), debug key setup |

## Commands

```sh
npm install && npm test                      # every workspace's tests (+ package.py --check and the comment lint)
npm run lint                                 # no comments in harns-layout or core, only docstrings
(cd app && HC_TEST_HOST=homelab-compute npm run test:integration)   # against real hc
(cd app/modules/harns-ssh/jvm && HARNS_TEST_SSHD=1 HC_TEST_HOST=homelab-compute ./gradlew test)
(cd app/modules/harns-terminal/jvm && ./gradlew test)
(cd app/android && ./gradlew :harns-voice:testDebugUnitTest -PreactNativeArchitectures=arm64-v8a)   # model pin, WAV, speech edges
(cd app && npx expo prebuild -p android --clean --no-install)   # then add android/local.properties (sdk.dir)
(cd app/android && ./gradlew :app:assembleDebug)   # dev client; register with `npx eas-cli upload`
(cd app/android && ./gradlew :app:assembleRelease) && app/scripts/release-check.sh
```

## Gotchas

- **hc link:** plain hello line, then frames `[channel u32][kind u8][len u32][payload]`; RESIZE is u16 cols,rows.
  Stream channels register while the reply is parsed. hc runs argv without the login PATH and doesn't expand `~`:
  start programs through `startIn` (`app/src/services/launch.ts`).
- **Session key:** `machine/address@created` (`app/src/services/session-key.ts`) everywhere a live session is keyed.
- **Debug paths never ship:** guard each use site inline with `(__DEV__ || process.env.EXPO_PUBLIC_HARNS_DEV === "1")`
  (Metro folds it per file only); `release-check.sh` greps the bundle.
- **Builds:** EAS cloud builds run out of memory on Skia; build locally and `eas upload`. `app/android/` is generated.
- **Voice (native):** harns-voice builds transcribe.cpp (fetched at a pinned commit, SHA-256-checked, patched) with
  CMake 3.22.1 and NDK 27 from the Android SDK (`sdkmanager "cmake;3.22.1" "ndk;27.1.12297006"`), for arm64-v8a and
  x86_64 only; the first build fetches it (network). `-PharnsVoiceArmArch=…` changes ggml's arm64 features. The model
  (Q8_0, 886 MB) is never bundled: Settings › Voice input downloads it. `HarnsVoice.transcribeFile(path, hints)`
  transcribes a 16 kHz mono WAV through the same engine (emulator tests). After changing a `.patch` or the patch list,
  delete `app/modules/harns-voice/android/.cxx` and `build`, or the build reports "Reversed patch".
- **Voice (GPU):** dictation loads `libharnsvoice_opencl.so` (arm64; ggml OpenCL with Adreno kernels) and falls back to
  `libharnsvoice.so` (CPU). `transcribe-opencl.patch` holds the GPU fixes (whole-tensor uploads, F16 embedding/conv,
  decoder attention on compiler E031.45+, single-row softmax, `GGML_OPENCL_PRIORITY=low`); `openclSettings()` in
  `Whisper.kt` sets ggml's env before the library loads. Test GPU changes with the app's run parameters (timestamps
  off, real hints) on a phone; `GGML_OPENCL_OPFILTER` bisects ops. The voice benchmark (marked BENCHMARK, its engines in
  `bench-engines.cmake`, `-PharnsVoiceBench=false` leaves them out) is no longer reachable from Settings and goes later.
- **Build commit:** stamp release builds with `EXPO_PUBLIC_COMMIT=<sha>` (Settings shows it); stop the Gradle daemon
  first and `--rerun` `createBundleReleaseJsAndAssets`, or the old value is kept.
- **Release signing:** `app/android-keys/` (gitignored) holds the release key; every update must use it, and a release
  build without it fails. minSdk is 31.
- **Background:** JS timers pause in the background unless the `HarnsWatch` headless task (held by `WatcherService`) runs.
- **Cloud emulator:** budgeted (20 h total, logged in `.local/cloud-log.md`); always stop sessions.
- **Readers:** after editing `core/readers/` run `node core/scripts/bundle-readers.mjs` (the app's bundled copy) and
  `python3 harns-layout/scripts/package.py` (the layouts' copies). Readers continue from `--offset` (log files:
  `read_tail`; database rows: `read_rows`, with a fingerprint in `HINT`) and start over only when they must; never
  re-send a whole session each read. The compressed reader must fit Windows' command line (`tests/sessions.mjs`);
  `compressProgram` strips docstrings and comments first (Python 3.9+), ~3,800 characters spare at 0.1.7.
- **New harness:** copy the closest adapter in `core/model/harnesses/` and register it where the others are (PROGRAMS,
  `send.ts`, `reading.ts` READ, `new-agent.ts`, past sessions, token usage, logo, `harnesses/index.js`); a program whose
  first message needs a flag goes in `MESSAGE_AS_ARGUMENT` with it (agy: `-i`).
- **Diagrams:** the app and the layout draw mermaid with the same Pele pin (layout `package.json` devDependency, app
  dependency); `core/model/diagram-bake.js` writes the theme in (no CSS variables in herdr's renderer or
  react-native-svg). Pele is ESM: the app's Jest `transformIgnorePatterns` lists it. Change both pins together.
- **Session buttons:** `/effort` and `/model` act like typing them, so Claude Code also saves the level as the default for
  new sessions. `hc send` from an agent wraps text as an `<hc>` note (a slash command won't run); test with `hc keys`.
- **Harness commands:** each harness's built-in `/` commands are a fixed list (`core/model/harnesses/builtin-commands.js`,
  taken from the versions named there); refresh it when a harness adds commands. What a machine adds is read live.
- **Terminal states:** hc's `finished` event carries no `state`, and status events nest theirs (`status.state`); a
  "done" check shows while `status.state` is done and `turn` > `labels["herdr.seen"]`, which viewing an agent raises.
- **Knowledge Base:** `.kb` links to the vault's `Knowledge Base/harns/` (gitignored): `BACKLOG.md` and one folder per
  effort (STORY/SPEC/TASKS).
- Never write the `herdr-app` or `ovis-layout` hc documents. Never persist passwords.
