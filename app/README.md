# harns for Android

A native React Native + Expo app (application ID `dev.azaeldrm.harns`) that shows every machine's coding agents, their
chats and live terminals, over SSH to each machine's herdr-core (`hc connect`).

**Stack:** Expo SDK 58.1 · React Native 0.88.1 · React 19.3.0 · Expo Router (routes in `src/app/`) · Zustand · MMKV
(react-native-mmkv 4, Nitro) · expo-sqlite · TypeScript 6. Native modules live in `modules/`.

## Install

Download `harns-<version>-arm64.apk` from [Releases](https://github.com/azaeldrm/harns/releases) (Android 12+, arm64) and
open it on your phone. Each machine you add needs [herdr-core](https://herdr.dev) (`hc`), Python 3, and SSH reachable
over Tailscale.

## Agents on the phone itself

A build made for it also lists **This phone** among the machines and runs Pi there, with a terminal, git, Python and
`npm` for installing other agents, no computer needed. Released APKs don't include it. See `../docs/operations.md`, "This phone".

## Keyboard

With a hardware keyboard, on a phone or a tablet, the keys are the desktop layout's:

| Keys | What they do |
| --- | --- |
| Enter, Shift+Enter | Send; a new line |
| Alt+Enter | Queue the message for when the turn ends |
| Esc | Close what's open, else stop a working agent, else go back |
| Alt+Up, Alt+Down | The agent before or after, as the machines list them |
| Alt+Shift+Up, Alt+Shift+Down | The first agent of the machine before or after |
| Ctrl+Alt+Up, Ctrl+Alt+Down | The agent and its sub-agents, in turn |
| Alt+Left, Alt+Right | The agent's chat; its terminal |
| Ctrl+Up, Ctrl+Down | Scroll the chat by a few lines, or on while held |
| Ctrl+B | On a tablet, hide both side panes, or bring them back |
| Up, Down, then Enter or Tab | Choose in the skills menu |
| Up, Down, then Enter | Answer an agent's question, while the box is empty |
| Ctrl+V | Attach the image on the clipboard |
| Right Ctrl, tapped alone | Dictate; tapped again, or Enter, sends it. Shift+Enter keeps it to edit, Esc drops it |

In a focused terminal every key goes to the program but Alt+arrows, Alt+Shift+arrows and Ctrl+Alt+arrows. On a touchpad,
two fingers from left to right go back.

## Build it yourself

You need Node.js, JDK 17+, and the Android SDK (see `../docs/operations.md`).

Release builds require a signing key in `app/android-keys/` (gitignored). Create your own keystore:

```sh
mkdir -p app/android-keys
keytool -genkeypair -v -keystore app/android-keys/my-release.keystore \
  -alias harns -keyalg RSA -keysize 2048 -validity 10000
```

Then create `app/android-keys/keystore.properties` with the fields `plugins/with-release-signing.js` reads:

```properties
storeFile=my-release.keystore
storePassword=your-store-password
keyAlias=harns
keyPassword=your-key-password
```

An APK signed with your own key cannot update the published release APK in place: uninstall one before installing the
other, and keep your keystore so later builds can update yours.

Voice comes from Roar's `v0.1.0` GitHub release tarball, installed by `npm ci` with prebuilt Android native libraries
(pass `-ProarHexagon=false` to omit the Hexagon NPU backend). From the repository root, install dependencies and build
the arm64 release APK:

```sh
npm ci
cd app
npx expo prebuild -p android --clean --no-install
printf 'sdk.dir=%s\n' "${ANDROID_HOME:-$HOME/Android/Sdk}" > android/local.properties
cd android
./gradlew :app:assembleRelease -PreactNativeArchitectures=arm64-v8a
./gradlew --stop
```

The signed APK is written to `app/android/app/build/outputs/apk/release/app-release.apk`.

## Development loop (optional cloud emulator)

You can develop against a physical Android phone or a local Android emulator without any of the setup below. The
optional cloud-emulator loop uses an **Expo cloud Android emulator** (EAS): it requires your own Expo account, and
because `app.json`'s `owner` and `projectId` belong to the maintainer, point them at your own Expo project before
uploading a dev client to EAS.

Environment variables used by the dev scripts and e2e flows:

- `HARNS_DEV_MACHINES` — comma-separated SSH host names to forward (at most 20, e.g. `devbox,devbox-gpu`). The `n`th
  host (0-based) is forwarded on `127.0.0.1:2201+n`, and the first host is the main machine the e2e flows link.
- `HARNS_DEV_USER` — SSH user name for the e2e flows (optional; defaults to `$(id -un)`).
- `EXPO_PUBLIC_HARNS_DEV_MACHINES` and `EXPO_PUBLIC_HARNS_DEV_USER` — the same values for Metro, which only inlines
  `EXPO_PUBLIC_*` variables (`src/dev/endpoints.ts` maps configured hosts to `10.0.2.2:2201+n`; `src/dev/Diagnostics.tsx`
  shows its "Link dev machine" button when both are set).
- `HARNS_DEV_FOLDER` — optional working folder for `e2e/new-agent.sh` (defaults to `~`).
- `CLOUD_DEVICE_HELPER` — the script `cloud-validate.sh` starts, reaches and stops the cloud device with. It isn't in this
  repository (the maintainer's is an agent skill), so without your own the flows can't run.

1. **Dev client:** native changes need a new dev client. Build it locally (EAS's cloud builder runs out of memory
   compiling Skia; local builds take ~2.5 min):
   `npx expo prebuild --platform android && (cd android && ./gradlew :app:assembleDebug)`. Install it with
   `scripts/cloud-validate.sh --apk android/app/build/outputs/apk/debug/app-debug.apk …`, or upload it to your own EAS
   project with
   `npx eas-cli@latest upload --platform android --build-path android/app/build/outputs/apk/debug/app-debug.apk --json`
   and pass `--build-id <id>`. JS-only changes don't need a new client.
2. **Metro:** start Metro from `app/` with the `EXPO_PUBLIC_*` variables exported, e.g.
   `EXPO_PUBLIC_HARNS_DEV_MACHINES="$HARNS_DEV_MACHINES" EXPO_PUBLIC_HARNS_DEV_USER="${HARNS_DEV_USER:-$(id -un)}" npx expo start --dev-client`,
   and pass its port via `--metro-port <port>` (or `METRO_PORT`).
3. **Machines:** `HARNS_DEV_MACHINES=devbox,devbox-gpu ../scripts/dev-forward.sh start` exposes each host's SSH on
   `localhost:2201+n` (the cloud device can't use a tailnet or ports below 1024); the debug build's endpoint map
   (`src/dev/endpoints.ts`) points those machine names there. `../scripts/dev-authorize-key.sh` authorizes a debug
   build's public key on `HARNS_DEV_MACHINES` (or `--target <host>`), and `../dev/test-sshd` is a throwaway sshd + hc on
   `:2222` for password-once tests.
4. **Validate:** `HARNS_DEV_MACHINES=devbox scripts/cloud-validate.sh --metro-port <port> --build-id <id> <flow…>` (or
   `--apk <path>`) runs agent-device flows from `e2e/` in one cloud session and always stops it.

## Tests

- `npm test` (unit, Jest + jest-expo); `npm run typecheck`; `npx expo-doctor`
- `HC_TEST_HOST=devbox npm run test:integration` (real hc on a reachable host and the `dev/test-sshd` container)
- Optional cloud flows: `HARNS_DEV_MACHINES=devbox scripts/cloud-validate.sh --metro-port <port> --build-id <id> smoke` (see `e2e/ALL`)

Debug-only code (`src/dev/`, the `dev/*` routes) sits behind `__DEV__ || process.env.EXPO_PUBLIC_HARNS_DEV === "1"`,
written out at each use, so release builds drop it (`scripts/release-bundle.mjs` at the root checks).
