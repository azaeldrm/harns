# harns for Android

A native React Native + Expo app (application ID `dev.azaeldrm.harns`) that shows every machine's coding agents, their
chats and live terminals, over SSH to each machine's herdr-core (`hc connect`).

**Stack:** Expo SDK 58.1 · React Native 0.88.1 · React 19.3.0 · Expo Router (routes in `src/app/`) · Zustand · MMKV
(react-native-mmkv 4, Nitro) · expo-sqlite · TypeScript 6. Native modules live in `modules/`.

## Development loop (cloud emulator, no physical phone needed)

Work happens on homelab-compute; validation runs on an **Expo cloud Android emulator** (skill `expo-cloud-device`).

1. **Dev client:** native changes need a new dev client. Build it locally and register it with EAS (EAS's cloud
   builder ran out of memory compiling Skia; local builds take ~2.5 min and cost nothing):
   `npx expo prebuild --platform android && (cd android && ./gradlew :app:assembleDebug)`, then
   `npx eas-cli@latest upload --platform android --build-path android/app/build/outputs/apk/debug/app-debug.apk --json`
   and add the build id from the printed URL to `../.local/builds.md`. JS-only changes don't need a new client.
2. **Metro:** start or reuse it with the `expo-session` skill from `app/`, and write its port to
   `../.local/run/metro.port`.
3. **Machines:** `../scripts/dev-forward.sh start` exposes homelab, homelab-compute and homelab-media SSH on
   localhost:2201–2203 (the cloud device can't use the tailnet or ports below 1024); the debug build's endpoint map
   (`src/dev/endpoints.ts`) points machine names there. `../dev/test-sshd` is a throwaway sshd + hc on :2222 for
   password-once tests.
4. **Validate:** `scripts/cloud-validate.sh <flow…>` runs agent-device flows from `e2e/` in one budgeted session
   (20 hours total, logged in `../.local/cloud-log.md`) and always stops it.

## Tests

- `npm test` (unit, Jest + jest-expo); `npm run typecheck`; `npx expo-doctor`
- `HC_TEST_HOST=homelab-compute npm run test:integration` (real hc and the test container)
- Cloud flows: `scripts/cloud-validate.sh smoke` (see `e2e/ALL`)

Debug-only code (`src/dev/`, the `dev/*` routes) sits behind `__DEV__ || process.env.EXPO_PUBLIC_HARNS_DEV === "1"`,
written out at each use, so release builds drop it (`scripts/release-bundle.mjs` at the root checks).
