# Operations

What the code and the checks can't tell you about devices, builds and the desktop app. Read the part you need.

## Android builds

- Build locally and register the dev client with `npx eas-cli upload`: EAS's cloud builders run out of memory on Skia.
- Voice comes from Roar's `v0.2.1` GitHub release (`app/package.json` pins the prebuilt `roar-v0.2.1.tgz` tarball,
  including arm64-v8a CPU/Vulkan/Hexagon and x86_64 CPU libraries plus the DSP asset): `npm ci` installs it with no
  local checkout or Hexagon toolchain. To update Roar, change the URL in `app/package.json` to a new tag and run
  `npm install`.
- `app/android/` is generated: `npx expo prebuild -p android --clean --no-install` in `app/`, then write `sdk.dir` to
  `app/android/local.properties`.
- Every update must be signed with the key in `app/android-keys/` (gitignored). A release build fails without it.
- Arm64 builds include Roar's prebuilt Hexagon NPU backend by default. Opt out with `-ProarHexagon=false` (or
  `--no-hexagon` in `scripts/release.mjs`) for a CPU + Vulkan GPU-only build.
- For manual release builds outside `scripts/release.mjs`, set `EXPO_PUBLIC_COMMIT=<sha>`, stop the Gradle daemon first,
  rerun `:app:createBundleReleaseJsAndAssets --rerun`, and run `app/scripts/release-check.sh` (pass `--no-hexagon` when
  built with `-ProarHexagon=false`).
- `app/android/` keeps the settings and assets of its last prebuild: after `app/app.json` or a plugin changes, prebuild
  again with `--clean`. A stale `app/android/` can leave native libraries uncompressed or notices missing;
  `app/scripts/release-check.sh` fails uncompressed libraries and APKs over 80 MB. A good arm64 build is 37 MB.

### Releasing

`scripts/release.mjs` (`npm run release`) builds, verifies and publishes the arm64 Android APK from a clean `origin/main`
checkout:

1. On a branch, bump versions: `npm run release -- <x.y.z> --bump` (updates `app/app.json`, `app/package.json` and
   `package-lock.json`, computing `versionCode = major*10000 + minor*100 + patch`).
2. Commit the version bump, open a PR and merge it into `main`.
3. Check out `main`, pull, and run `npm run release -- <x.y.z> --dry-run` (pass `--no-hexagon` to opt out of the Hexagon
   NPU backend). Preflight verifies `node_modules/roar` is installed with its prebuilt native libraries. It prebuilds
   `app/android/` clean, builds the signed arm64 APK, runs `app/scripts/release-check.sh` plus ABI, build-path
   (including `assets/dsp/*.so`, stripped by `scripts/release.init.gradle`), signing, badging and commit checks, copies
   the APK and `.sha256` to `.local/out/`, and prints the `gh release create` command without publishing.
4. Publish: `npm run release -- <x.y.z>`.

## Tests that need a machine

- `HC_TEST_HOST=<host> npm run test:integration` in `app/`: real hc.
- `HARNS_TEST_SSHD=1 HC_TEST_HOST=<host> ./gradlew test` in `app/modules/harns-ssh/jvm`: real SSH, with `dev/test-sshd` up.
- `hc send` from an agent wraps its text in an `<hc>` note, so a slash command doesn't run: use `hc keys`. `/effort` and
  `/model` also change Claude Code's default for new sessions.

## Voice (Roar)

- On-device speech-to-text comes from Roar's `v0.1.0` GitHub release tarball (`app/package.json`, installed as
  `node_modules/roar` with prebuilt native libraries in `android-core/prebuilt/`). To update, change the URL to a new
  release tag and run `npm install`.
- In prebuilt mode Roar needs no NDK, CMake or Hexagon toolchain of its own (Expo and React Native still use the Android
  SDK's NDK and CMake). Pass `-ProarHexagon=false` (or `--no-hexagon` in `scripts/release.mjs`) to omit the Hexagon NPU
  backend and ship CPU + Vulkan GPU only.
- `app/app.json` registers the `"roar"` plugin and `app/plugins/with-roar-notices.js` (copies Roar's `NOTICE` and
  `LICENSES.md` into Android `assets/notices/` at prebuild). `app/scripts/release-check.sh` checks both notices and runs
  `node_modules/roar/scripts/release-apk-check.sh`.
- See Roar's `README.md` (`node_modules/roar/README.md`) for the model matrix, NPU/GPU/CPU routing, benchmarks, and
  building Roar from source.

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

## This phone (`app/modules/harns-phone`)

harns can list the phone itself as a machine and run Pi on it. It is off in every build unless asked for, since the tools
add about 60 MB:

```sh
node scripts/phone-toolset.mjs   # once, and after a change to toolset.json or jail.c; needs the NDK
cd app/android && ./gradlew :app:assembleRelease -PreactNativeArchitectures=arm64-v8a -PharnsPhoneMachine=true
```

- `scripts/phone-toolset.mjs` downloads the packages pinned in `toolset.json` (Termux's arm64 builds, hc and Pi), checks
  their checksums and writes `toolset/` in that module (gitignored). Termux deletes a package's old version when
  it publishes a new one: a 404 means running it with `--update`, which pins the current ones. Commit the new pins.
- Android runs programs only from the app's native library folder, so every program is a `lib*.so` there and
  `files/phone/usr/bin` holds links to them, made again at each start because an install moves that folder.
- An agent may still run `./script.sh` it wrote: `termux-exec`, preloaded into every program, starts it through Android's
  linker. It does so only in the home folder, `TMPDIR` included (`TERMUX_APP__DATA_DIR`), because hc can't start that way
  and Node would take the linker for itself.
- hc is static and ignores the preload, so `hc run pi` fails where `hc run bash -lc pi` works. harns starts agents through
  the login shell and isn't affected.
- hc is started with `hc server start`, never by `hc connect`: an hc that starts itself makes up its own environment,
  without the preload and with a `/tmp` that Android lacks.
- The phone's programs run as harns's own Android user. `cpp/jail.c` keeps them from the Keystore, which would open harns's
  SSH key for them, and harns keeps its memory closed to them (`Phone.guardMemory`). Anything new that runs on the phone
  must start through `libjail.so`, as everything in `Toolset` does.
- They can still read and change harns's files: machine names and addresses, drafts, queued messages and saved chats are not
  encrypted. The SSH key is sealed, so they can't sign in to other machines with it. Run only agents you trust there.
- The tools include `npm`. A person adds agents in a terminal there: `npm install -g <package>`, or a program built for
  Android put in `~/.local/bin`, which comes first in `PATH` and stays through updates of harns. New agent lists the agents
  found (`PHONE_PROBE`); one harns doesn't know opens as a plain terminal.
- Pi comes with harns, so This phone works at once and without a network, but it's the person's: `pi/give.mjs` runs once, on
  the first start, and installs it with `npm install -g` from the package in the APK. `pi update` and npm then manage it; a
  later harns brings no newer Pi, replaces none and doesn't bring back a removed one. The package has only the npm
  dependencies its bundle loads by name (`piNeeds` in `toolset.json`); the first real `pi update` adds the rest, about 140 MB.
- The same script turns on `app/modules/harns-phone/pi` in Pi's settings, a Pi package with harns's logo as the header and its
  colours as a theme (kept only if no theme was chosen). `pi remove` or Pi's settings undo it, and it doesn't come back. It's
  part of the tools, so it's updated with harns.
- Not every program made for Android runs there: Android starts those in the home folder through its linker, which Go
  programs see as an extra argument (Crush 1.1.0 stops at once), and Bun takes for its own file. Node's run (Pi and Qwen Code were tried).
- `app/scripts/release-check.sh` refuses such a build for its size: pass `MAX_MB=120`.
- hc and the agents stop when Android stops harns: nothing keeps them running in the background yet.
- The tools have no `ssh`, so hc on the phone can't reach other machines yet.
- Long-pressing This phone opens its machine card backed by `HarnsPhone.deviceInfo()` rather than the Linux shell probes
  (Android blocks `/proc/stat` and `/proc/loadavg` for apps and has no `/etc/os-release`): it shows maker/model, Android
  version, uptime, CPU cores (and load/usage if readable), RAM, internal storage, battery level and charging, plus
  harns's unpacked tools version, hc status, and installed harnesses (with Pi's version).

## harns's state over adb

```sh
adb shell dumpsys activity provider dev.azaeldrm.harns/.bridge.BridgeProvider
```

prints JSON after Android's own lines: version and commit, whether the build has This phone, the settings, the machines in
their order (a machine's name is its address) with their connection, how many drafts, queued messages and cached chats
there are, and which agents This phone has. Use it to check what harns is set to instead of driving the screen.

- harns must be running, in front or in the background; the dump doesn't start it. "No providers match" means it isn't.
- Android gives it only to holders of the `DUMP` permission: adb's shell, not other apps or the agents on the phone.
- `app/src/services/state-dump.ts` lists what may be in it. A new setting or machine field doesn't compile until it's marked
  there. Never add texts, keys or tokens: the dump ends up in agents' chats.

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
  `python harns-layout/scripts/render-backdrops.py` (Pillow and JetBrains Mono: fontconfig's match or the copy in the
  OS font folders). They are 480 × 480 on a 6 × 13 px cell grid; the animals keep the sizes of the original 480 × 272
  frame so a square clip covering a landscape pane shows them no larger.
- `fs.writeFile` saves binary data as an empty file: write base64 text and let the system decode it.
- Sizes from `on_size_change` are zoomed pixels: convert them with `designPx`.
- A reload starts views over: keep what the person made or chose in shared state (agent-chat's `Kept`).
- Screenshots use the demo project (`scripts/demo.py`), never real sessions' folders and branches.
