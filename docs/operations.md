# Operations

What the code and the checks can't tell you about devices, builds and the desktop app. Read the part you need.

## Android builds

- Build locally and register the dev client with `npx eas-cli upload`: EAS's cloud builders run out of memory on Skia.
- `app/android/` is generated: `npx expo prebuild -p android --clean --no-install` in `app/`, then write `sdk.dir` to
  `android/local.properties`.
- Every update must be signed with the key in `app/android-keys/` (gitignored). A release build fails without it.
- Optional Cohere 2B model host: put a single-line HTTPS base URL (e.g. `https://models.example.test/cohere-2b`) in
  `app/model-host.local` (gitignored; blank lines and `#` comments are ignored). Without it, builds still succeed and
  don't offer Cohere 2B: no row, no download. Public releases pass `-PharnsPublicRelease=true`, which ignores that file.
- For manual release builds outside `scripts/release.mjs`, set `EXPO_PUBLIC_COMMIT=<sha>`, stop the Gradle daemon first,
  rerun `:app:createBundleReleaseJsAndAssets --rerun`, and run `app/scripts/release-check.sh`.
- `app/android/` keeps the settings of its last prebuild: after `app.json` or a plugin changes, or when unsure, prebuild
  again with `--clean`. A stale one still builds, but stores native libraries uncompressed (248 MB instead of ~90) and the
  NPU can't load; `release-check.sh` fails such an APK, and one over 150 MB. Good builds: 86-96 MB arm64, 121 MB universal.

### Releasing

`scripts/release.mjs` (`npm run release`) builds, verifies and publishes the arm64 Android APK from a clean `origin/main`
checkout:

1. On a branch, bump versions: `npm run release -- <x.y.z> --bump` (updates `app/app.json`, `app/package.json` and
   `package-lock.json`, computing `versionCode = major*10000 + minor*100 + patch`).
2. Commit the version bump, open a PR and merge it into `main`.
3. Check out `main`, pull, and run `npm run release -- <x.y.z> --dry-run`. It prebuilds `app/android/` clean, builds the
   signed arm64 APK with `-PharnsPublicRelease=true`, runs `app/scripts/release-check.sh` plus ABI, signing, badging,
   commit, model-host and build-path checks (`scripts/release.init.gradle` keeps this computer's folders out of the
   native libraries), copies the APK and `.sha256` to `.local/out/`, and prints the `gh release create` command without
   publishing.
4. Publish: `npm run release -- <x.y.z>`.

## Tests that need a machine

- `HC_TEST_HOST=<host> npm run test:integration` in `app/`: real hc.
- `HARNS_TEST_SSHD=1 HC_TEST_HOST=<host> ./gradlew test` in `app/modules/harns-ssh/jvm`: real SSH, with `dev/test-sshd` up.
- harns-voice's pure code (`ModelPin`, `EncoderPin`, `CohereNpu`, `ModelTls`, `Session`, `Wav`, `Speech`, `Threads`) is tested without
  the Android SDK by `app/modules/harns-voice/jvm`, which `npm run check` runs: keep code that needs Android out of those files.
- `hc send` from an agent wraps its text in an `<hc>` note, so a slash command doesn't run: use `hc keys`. `/effort` and
  `/model` also change Claude Code's default for new sessions.

## Voice (`app/modules/harns-voice`)

- Needs `sdkmanager "cmake;3.22.1" "ndk;27.1.12297006"`; the first build downloads transcribe.cpp.
- After changing a `.patch` or the patch list, delete the module's `android/.cxx` and `android/build`, or the build
  reports "Reversed patch".
- Test GPU changes on a phone, with the app's own parameters (timestamps off, real hints). `GGML_OPENCL_OPFILTER` bisects
  operations. `HarnsVoice.transcribeFile(model, path, hints)` runs a 16 kHz mono WAV through the same engine, on an emulator too.
- Whisper on the NPU (Snapdragon 8 Gen 3 only): Qualcomm's compiled encoder through ONNX Runtime's QNN provider
  (`libharnsvoice_npu.so`, loaded only when it's chosen), our decoder on the GPU. ONNX Runtime 1.29.0 was built against QNN
  2.42, harns packages QNN 2.52 and Qualcomm made the encoder with 2.50, so ONNX Runtime's version check is off: when a newer
  ONNX Runtime is on Maven, move both pins together (including the notice pins in
  `app/modules/harns-voice/android/build.gradle` and `app/scripts/release-check.sh`, which ship
  `assets/notices/qnn-runtime-2.52.0-NOTICE.txt` and `assets/notices/onnxruntime-1.29.0-ThirdPartyNotices.txt` in the APK)
  and suspect this first if the NPU won't open. The NPU loads `libQnnHtpV75Skel.so` from a real folder, so the app
  keeps `useLegacyPackaging` (libraries unpacked on install). Its log says `whisperNpu on the NPU` or that it fell back.
- Long dictations go through `StreamChunker` (`Speech.kt`). Pieces are cut while recording at the first pause of 350
  ms after 12 s (the quiet level follows the room's noise) or at 30 s (with 1 s of overlap that the join removes), and
  transcribed meanwhile. A recording that gave no piece (under 12 s, or no such pause) is transcribed at ✓, cut the same
  way above 30 s: Whisper with timestamps off drops whole sentences from one long input. `mergeChunkTexts` joins pieces
  without a full stop or capital at a mid-sentence pause; Whisper keeps the first piece's language. The `harns-voice`
  log says how many pieces were cut while recording or why none were, and each piece's times (never the words).
- On a phone whose GPU ggml can't use (Mali: MediaTek and the like), harns skips the GPU probe and loads the CPU engine
  directly. Settings' run-mode pill and the last-dictation line say CPU instead of a GPU that isn't there.
- Whisper small (270 MB, Q8_0) and Cohere Transcribe 2.0-nano (528 MB, Q8_0) are the CPU engines, tagged CPU in Settings
  and offered on every phone; the NPU Whisper encoder is offered only where `ModelPin.npuSupported` says so. Both CPU
  models cut no background pieces before 30 s (each piece is a full encode there). Whisper small is several times faster
  than turbo on the CPU but has a published LibriSpeech test-clean word error rate of 3.33% against turbo's 2.01%; Cohere
  Nano takes no hints, so its names are put right afterwards by `app/src/services/spelling.ts` and the SCOWL word list.
  Neither CPU model is chosen by itself.
- The encoder is downloaded out of Qualcomm's zip by HTTP Range requests (`EncoderPin.kt`, `Zip.kt`). If Qualcomm moves or
  changes it, the download says "not available": take the new release from `release_assets.json` in
  huggingface.co/qualcomm/Whisper-Large-V3-Turbo-Quantized and pin its entries' sizes, CRC and SHA-256 again.
- Cohere Transcribe 2.0 (2B) on the NPU (experimental, Snapdragon 8 Gen 3 only) is offered only in a build made with a
  model host (above). Its 2.3 GB download is then compiled on the phone into QNN context binaries by
  `libQnnHtpPrepare.so`, which adds ~37 MB to every APK (~90 MB installed). On an S24 Ultra that takes about 8 minutes
  (498 s), writes 2.8 GB and needs up to 4.1 GB of memory, so Android may close background apps meanwhile; it won't start
  with less than 2.9 GB free. The graphs are compiled with finalization optimization mode 3: with mode 2, QNN 2.51 and
  later make contexts about 1.7x bigger and the four no longer load together. The binaries are cached under
  `noBackupFilesDir/cohere-npu-ctx-*`, keyed by pin, QNN and ONNX Runtime versions, that mode and `Build.FINGERPRINT`, so a
  change in any of them compiles again. Hints go to the decoder's phrase boost (`transcribe-cohere-hints.patch`), and `spelling.ts`
  runs on its text too. If the NPU fails, the first of `ModelPin.fallbackOrder` on the phone transcribes; with none, the
  recording is kept in `cacheDir/last-failed-recording.wav`. Its downloads are HTTPS only and pinned by SHA-256, and
  their client alone (`ModelTls.kt`) also trusts CA certificates the person installed on the phone.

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
