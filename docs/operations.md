# Operations

What the code and the checks can't tell you about devices, builds and the desktop app. Read the part you need.

## Android builds

- Build locally and register the dev client with `npx eas-cli upload`: EAS's cloud builders run out of memory on Skia.
- Voice comes from `roar` (`"roar": "file:../../roar"` in `app/package.json`): clone Roar beside harns (`../roar`) and
  run `npm ci && npm run build` in it before running `npm ci` here. For git worktrees under `.local/worktrees/`, create
  one link from the main checkout so every worktree resolves `../../roar`:
  `ln -s ../../../roar .local/worktrees/roar`.
- `app/android/` is generated: `npx expo prebuild -p android --clean --no-install` in `app/`, then write `sdk.dir` to
  `app/android/local.properties`.
- Every update must be signed with the key in `app/android-keys/` (gitignored). A release build fails without it.
- Arm64 builds enable Roar's Hexagon NPU backend by default and require the LLVM Hexagon toolchain (`ROAR_HEXAGON_TOOLCHAIN`,
  or `<roar>/.local/toolchain/llvm-hmx/build` when unset). Opt out with `-ProarHexagon=false` (or `--no-hexagon` in
  `scripts/release.mjs`) for a CPU + OpenCL GPU-only build.
- Gradle compiles Roar's native code inside the Roar checkout (`android/build`, `android/.cxx`), so clean those folders
  there if Roar's native build or patches change.
- For manual release builds outside `scripts/release.mjs`, set `EXPO_PUBLIC_COMMIT=<sha>`, stop the Gradle daemon first,
  rerun `:app:createBundleReleaseJsAndAssets --rerun`, and run `app/scripts/release-check.sh` (pass `--no-hexagon` when
  built with `-ProarHexagon=false`).
- `app/android/` keeps the settings and assets of its last prebuild: after `app/app.json` or a plugin changes, prebuild
  again with `--clean`. A stale `app/android/` can leave native libraries uncompressed or notices missing;
  `app/scripts/release-check.sh` fails uncompressed libraries and APKs over 80 MB. A good arm64 build is 37 MB.

### CI

Roar is a private repository, so GitHub's runners don't have it. There, `npm run check` skips the steps that import it
(the app's types, the app's tests and the release bundle) and says so with a warning on the run's page, and lint leaves
out Roar's imports and types: a green check on GitHub hasn't tested the app. Run `npm run check` on a computer with Roar
before merging; it never skips there. Once CI can fetch Roar, the steps run by themselves (`scripts/roar.mjs`).

### Releasing

`scripts/release.mjs` (`npm run release`) builds, verifies and publishes the arm64 Android APK from a clean `origin/main`
checkout:

1. On a branch, bump versions: `npm run release -- <x.y.z> --bump` (updates `app/app.json`, `app/package.json` and
   `package-lock.json`, computing `versionCode = major*10000 + minor*100 + patch`).
2. Commit the version bump, open a PR and merge it into `main`.
3. Check out `main`, pull, and run `npm run release -- <x.y.z> --dry-run` (pass `--no-hexagon` to opt out of the Hexagon
   NPU backend). Preflight verifies `node_modules/roar` has `dist/` built, checks the Hexagon toolchain (unless
   `--no-hexagon`), and prints Roar's commit (local changes in it stop a release and warn in a dry run). It prebuilds `app/android/` clean, builds the
   signed arm64 APK, runs `app/scripts/release-check.sh` plus ABI, build-path (including Roar's path and
   `assets/dsp/*.so`, stripped by `scripts/release.init.gradle`), signing, badging and commit checks, copies the APK and
   `.sha256` to `.local/out/`, and prints the `gh release create` command without publishing.
4. Publish: `npm run release -- <x.y.z>`.

## Tests that need a machine

- `HC_TEST_HOST=<host> npm run test:integration` in `app/`: real hc.
- `HARNS_TEST_SSHD=1 HC_TEST_HOST=<host> ./gradlew test` in `app/modules/harns-ssh/jvm`: real SSH, with `dev/test-sshd` up.
- `hc send` from an agent wraps its text in an `<hc>` note, so a slash command doesn't run: use `hc keys`. `/effort` and
  `/model` also change Claude Code's default for new sessions.

## Voice (Roar)

- On-device speech-to-text lives in the linked `roar` checkout (`../roar`, installed as `node_modules/roar`).
- Android native builds need `sdkmanager "cmake;3.22.1" "ndk;27.1.12297006"` and, for `arm64-v8a` with Hexagon enabled,
  the LLVM Hexagon toolchain built via `node_modules/roar/scripts/build-hexagon-toolchain.sh` (set
  `ROAR_HEXAGON_TOOLCHAIN` or build into `<roar>/.local/toolchain/llvm-hmx/build`). Pass `-ProarHexagon=false` to build
  CPU + OpenCL GPU only.
- `app/app.json` registers the `"roar"` plugin and `app/plugins/with-roar-notices.js` (copies Roar's `NOTICE` and
  `LICENSES.md` into Android `assets/notices/` at prebuild). `app/scripts/release-check.sh` checks both notices and runs
  `node_modules/roar/scripts/release-apk-check.sh`.
- See Roar's `README.md` (`node_modules/roar/README.md`) for the model matrix, NPU/GPU/CPU routing, toolchain details,
  benchmarks, and Roar's own C++ and JVM tests.

## Hardware keyboard and touchpad (`app/modules/harns-keys`)

- The module stands in front of the activity window's events (a `Window.Callback`), since React Native tells neither Shift
  on Enter nor a touchpad's gestures. JS says what is on screen (`take`), and `src/services/keys.ts` hands each to the
  screen in front; what they do is in `src/ui/chat/keys.ts`. A key an on-screen keyboard makes up is never taken.
- `src/services/key-table.ts` is the one table of shortcuts, with what each needs to be taken; native gets it at the start
  and only looks presses up in it, so changing a chord is a change there alone. `app/README.md` lists them for people, and
  a test holds the table to the desktop's `harns.keys.json`.
- The voice key (`VOICE_KEY` in the table) is a tap of the right Ctrl with nothing else pressed, clicked or scrolled, told as it's
  let go. Alt+Space, tried first, never started a dictation on a tablet with a keyboard cover: the system and the
  on-screen keyboard app get a key before the app's window does, and one of them most likely keeps it.
- Android moves the focus out of a text box when an arrow has nowhere left to go in it; the module keeps it there.
- Two fingers left to right on a touchpad go back, unless they start over something that scrolls that way. Android sends
  them as a touch that follows the fingers (classified a two-finger swipe from Android 14), or, for a touchpad it takes for
  a mouse, as sideways scroll steps, negative to the right. That assumes the touchpad's natural scrolling is on: with it
  off, both are reversed. Android's own Back on a touchpad is a three-finger swipe, which apps don't get.
- A React Native Modal has a window of its own: it closes on Esc by itself, and `ui/still.tsx`'s Modal adds the swipe.
- `Rules.kt` is tested without the Android SDK by `jvm/`, which `npm run check` runs; the rest compiles in an APK build.

## Cloud emulator

- Read the `eas-simulator` skill (Expo plugin) first.
- Sessions bill by the minute from a 20-hour budget (`.local/cloud-log.md`). Use one session for a round of checks and
  stop it; JS changes load from Metro without a restart.
- Build for it alone: `./gradlew :app:assembleDebug -PreactNativeArchitectures=x86_64`.
- For a machine with an agent, start `dev/test-sshd`, copy `dev/test-sshd/fake/claude` to
  `/home/harnstest/.local/bin/claude` in it and run it there with `hc run --bg`.
- The developer menu opens over the app on first launch (Back closes it), and its floating button covers the chat's ⋯.
- Find the empty composer by `id="composer-input"`. Double tap with one `press … --count 2 --interval-ms 400`. Give
  `record start` an absolute path.

## The herdr desktop app

- Its API reference is `~/.config/herdr-app/AGENTS.md`. Load a mod once with `herdr-app check <mod folder>`.
- `harns-layout/scripts/install.py` changes the live app (`--no-switch` while developing). When the person wants
  a change there, install it and look at it.
- Drive an effect tied to an event (a ripple on landing) from the view, one native `transition` per step.
- `herdr-app shot` returns the last drawn frame, which is stale while the window is covered.
- A dialog opens only once other overlays close; `herdr-app status` lists them.
- Two animated elements with the same id in one view take each other's position: make ids unique to their owner.
- Play recurring status animations with `image(src).sprite()`. The [sprite-present branch](https://github.com/azaeldrm/herdr-app/tree/sprite-present)
  implements the native player. On versions without it, use a still image. Harns chooses at runtime in
  `src/shared/orbs.js` and `src/shared/working.js`.
- Chat backdrops run as pre-rendered WebP sprites, with still images on stock Herdr. Regenerate them with
  `python harns-layout/scripts/render-backdrops.py` (Pillow, Fontconfig and JetBrains Mono).
- `fs.writeFile` saves binary data as an empty file: write base64 text and let the system decode it.
- Sizes from `on_size_change` are zoomed pixels: convert them with `designPx`.
- A reload starts views over: keep what the person made or chose in shared state (agent-chat's `Kept`).
- Screenshots use the demo project (`scripts/demo.py`), never real sessions' folders and branches.
