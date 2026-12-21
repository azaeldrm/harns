# harns for Android

A native React Native + Expo app (application ID `dev.azaeldrm.harns`) that shows every machine's coding agents, their
chats and live terminals, over SSH to each machine's herdr-core (`hc connect`).

**Stack:** Expo SDK 58.1 · React Native 0.88.1 · React 19.3.0 · Expo Router (routes in `src/app/`) · Zustand · MMKV
(react-native-mmkv 4, Nitro) · expo-sqlite · TypeScript 6. Native modules live in `modules/`.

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
