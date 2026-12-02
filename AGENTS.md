# AGENTS.md

One repository for harns: the Android app, the herdr desktop layouts, and what they share. Each workspace has its own
guide: `app/AGENTS.md` (Expo rules) and `harns-layout/AGENTS.md` (layouts, mods, herdr.dev listings).

## Structure

| Folder | What it is |
|---|---|
| `app/` | harns for Android: Expo SDK 58, RN 0.88 (New Architecture), Expo Router, Zustand, MMKV, expo-sqlite, Reanimated 4 + Skia |
| `app/modules/harns-ssh/` | Local Expo module (Kotlin): SSH over ConnectBot sshlib, host-key pinning, `WatcherService`, notifications. `jvm/` builds its core (`SshCore`) for JVM tests |
| `app/modules/harns-terminal/` | Local Expo module: vendored Termux `terminal-emulator` + `terminal-view` (Apache-2.0 only, never `termux-shared`), fed by hc's attach stream |
| `app/e2e/` | agent-device flows for the Expo cloud emulator (`app/scripts/cloud-validate.sh`) |
| `core/` | Shared by app and layout: hc protocol (`core/hc/`), pure model (`core/model/`), session readers, probes, icons, orb engine, tokens |
| `harns-layout/` | The harns and herdr-chat layouts and mods; herdr.dev indexes this repo (topic `herdr-layout`), so `main` stays releasable |
| `dev/test-sshd/`, `scripts/dev-*` | Emulator-only helpers: a throwaway sshd + hc container, the SSH forwarder (localhost:2201–2203), debug key setup |

## Commands

```sh
npm install && npm test                      # every workspace's tests (+ package.py --check)
(cd app && HC_TEST_HOST=homelab-compute npm run test:integration)   # against real hc
(cd app/modules/harns-ssh/jvm && HARNS_TEST_SSHD=1 HC_TEST_HOST=homelab-compute ./gradlew test)
(cd app/modules/harns-terminal/jvm && ./gradlew test)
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
- **Release signing:** `app/android-keys/` (gitignored) holds the release key; every update must use it, and a release
  build without it fails. minSdk is 31.
- **Background:** JS timers pause in the background unless the `HarnsWatch` headless task (held by `WatcherService`) runs.
- **Cloud emulator:** budgeted (20 h total, logged in `.local/cloud-log.md`); always stop sessions.
- **Readers:** after editing `core/readers/` run `node core/scripts/bundle-readers.mjs` (the app's bundled copy) and
  `python3 harns-layout/scripts/package.py` (the layouts' copies).
- **Harness commands:** each harness's built-in `/` commands are a fixed list (`core/model/harnesses/builtin-commands.js`,
  taken from the versions named there); refresh it when a harness adds commands. What a machine adds is read live.
- **Terminal states:** hc's `finished` event carries no `state`, and status events nest theirs (`status.state`); a
  "done" check shows while `status.state` is done and `turn` > `labels["herdr.seen"]`, which viewing an agent raises.
- Never write the `herdr-app` or `ovis-layout` hc documents. Never persist passwords.
