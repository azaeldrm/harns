This is an Expo/React Native mobile application. Prioritize mobile-first patterns, performance, and cross-platform compatibility.

## Expo has changed — do not trust your training data

Expo ships breaking changes every SDK release. APIs you remember are likely renamed, moved, or removed. Before writing any code that touches an Expo, EAS, or React Native API:

1. Read the major version of the `expo` package in `package.json`.
2. Fetch the matching versioned docs: `https://docs.expo.dev/versions/v<major>.0.0/`
3. For anything else, fetch https://docs.expo.dev/llms.txt — an index of all Expo docs with corrections to common LLM misconceptions. Follow its links to the specific page you need; never answer from memory.

## Commands

Use `bunx` instead of `npx` if the project uses bun (`bun.lock` present).

```bash
npx expo install <package>  # ALWAYS use instead of npm/yarn/pnpm/bun add — resolves SDK-compatible versions
npx expo start              # start the dev server
npx expo lint               # lint
npx tsc --noEmit            # typecheck
npx expo-doctor             # diagnose dependency and config issues
npx expo install --fix      # fix incompatible package versions
```

Run lint and typecheck before declaring any task done.

## Navigation & Routing

- Use **Expo Router** for all navigation. Routes live in `src/app/` — every file there is a screen, `_layout.tsx` files define navigators. Keep non-route code (components, hooks, utils) outside `src/app/`.
- Import `Link`, `router`, and `useLocalSearchParams` from `expo-router`.
- Docs: https://docs.expo.dev/router/introduction.md

## Building with EAS

Use EAS to build, sign, and submit the app in the cloud (`eas build`, `eas submit`) and to ship over-the-air updates (`eas update`) — no local Xcode or Android Studio required. Run EAS CLI as `bunx eas-cli <command>` in Bun projects, or `npx eas-cli@latest <command>` otherwise; substitute that for bare `eas` in docs examples.
Docs: https://docs.expo.dev/eas/index.md

## Rules

- If `ios/` and `android/` directories do not exist, they are generated (Continuous Native Generation). Never create or edit them by hand — configure native behavior in `app.json` and config plugins.
- Expo Go only includes its bundled native modules. After adding a library with native code, the app needs a development build: `npx expo run:ios|android` locally, or `eas build --profile development`.
- Prefer recommended Expo modules over third-party libraries, and check your available skills before adding dependencies. Docs: https://docs.expo.dev/versions/latest/index.md

## Checking on a cloud emulator (Expo Simulators)

Read the `eas-simulator` skill (Expo plugin) first; these are harns's specifics. Sessions bill per minute.
- **One session per round of checks.** Start it once (`app/scripts/cloud-validate.sh --apk …` or the expo-cloud-device
  helper with `--idle 5`), install once, sign in once, then check each change step by step with screenshots. JS changes
  load from Metro: never restart a session to retry a step. Stop it when the round is done.
- **Build for the emulator only:** `cd android && ./gradlew :app:assembleDebug -PreactNativeArchitectures=x86_64`
  (a debug build: the dev client loads JS from Metro on :8090, and "harns-test" resolves to 10.0.2.2:2222 only in debug).
- **A machine with an agent:** `dev/test-sshd` (password in its `.env`) runs `dev/test-sshd/fake/claude`, a stand-in
  Claude Code (session log, model/effort/mode, Shift+Tab modes, `/model`, `/effort`). Copy it to
  `/home/harnstest/.local/bin/claude`, then `hc run --bg /home/harnstest/.local/bin/claude` in `~/work` and
  `hc label <t> harns.title="Stand-in session"` (the container's hc server lacks ~/.local/bin on its PATH).
- **Gotchas:** the dev client's developer menu opens over the app on first launch (Back closes it); its floating
  dev-tools button covers the chat header's ⋯ (a tap at its edge misses: drag the button away or turn it off in the
  dev menu first; release builds have no button); an empty composer reports its
  placeholder, so select it by `id="composer-input"`; each agent-device call takes seconds, so a quick double tap is
  one `press … --count 2 --interval-ms 400`; `record start <path>` resolves the path from the shell's cwd, so give an
  absolute path under `.local/`.
