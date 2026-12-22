<p align="center">
  <img src="docs/images/logo.png" alt="harns" width="96">
</p>

<h1 align="center">harns</h1>

<p align="center">
  The coding agents running on all your machines, in one place: on your desktop and on your phone.
</p>

harns shows every Claude Code, Codex, Pi, OpenCode, Hermes and Antigravity session across your machines, grouped by
machine, each as a readable chat or its live terminal. You can start agents, reply to them, interrupt them and keep an
eye on quota from either screen. It works through [herdr-core](https://herdr.dev) (`hc`), so nothing extra runs on
your machines beyond Python 3.

It was built for running many agents on several computers (a workstation, a homelab, a GPU box) without opening an SSH
session for each one, and for keeping up with them from your phone when you're away from your desk.

<p align="center">
  <img src="docs/images/devices.png" alt="harns in the Herdr desktop app and on Android">
</p>

## What's here

| Folder | What it is |
|---|---|
| [`app/`](app/) | **harns for Android**: connects over SSH to each machine's `hc` and shows its agents, their chats and live terminals |
| [`harns-layout/`](harns-layout/) | The **harns** and **herdr-chat** layouts and the **agent-chat** and **markdown-files** mods for the [Herdr](https://herdr.dev) desktop app, as listed on herdr.dev |
| [`core/`](core/) | Code both of them use: session readers (run on each machine through `hc`), probes, model code, icons and theme tokens |

## Stack

- **Android app:** Expo SDK 58, React Native 0.88, React 19, TypeScript, Expo Router, Zustand, MMKV, expo-sqlite and
  Skia. SSH, the terminal, sharing and the Hoxus bridge are native Kotlin modules (`app/modules/`); voice comes from `roar`.
- **Desktop:** JavaScript mods for the Herdr app. [Pele](https://github.com/obsidianmd/pele) draws Mermaid diagrams.
- **On each machine:** Python 3 session readers that `hc` runs to read the transcripts the agents write.

## Install

- **Desktop:** in the Herdr app, ask your agent to add the harns layout from herdr.dev. Or, from a clone, run
  `harns-layout/install.sh` (on Windows, `python harns-layout/scripts/install.py`). See
  [harns-layout/README.md](harns-layout/README.md).
- **Android:** download the APK from [Releases](https://github.com/azaeldrm/harns/releases) (Android 12+, arm64). Each
  machine you connect to needs [herdr-core](https://herdr.dev) (`hc`), Python 3, and SSH reachable over your
  [Tailscale](https://tailscale.com) network (which the app assumes). To build the APK yourself instead, see
  [app/README.md](app/README.md) and [docs/operations.md](docs/operations.md).

## Development

```sh
npm install      # every workspace
npm test         # every workspace's tests
npm run check    # everything CI runs: lint, types, tests, the JVM modules and the release bundle
```

[AGENTS.md](AGENTS.md) has the rules for working in this repository.

## License

[MIT](LICENSE)
