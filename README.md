# harns

One repository for everything harns:

| Folder | What it is |
|---|---|
| [`app/`](app/) | **harns for Android**: a native React Native + Expo app that shows every machine's coding agents, their chats and live terminals, over SSH to each machine's [herdr-core](https://herdr.dev) (`hc`) |
| [`harns-layout/`](harns-layout/) | The **harns** and **herdr-chat** layouts and the **agent-chat** and **markdown-files** mods for the Herdr desktop app, as listed on herdr.dev |
| [`core/`](core/) | What both share: the session readers (run on each machine through `hc`), probes, pure model code, icons, the orb engine and the theme tokens |

`npm install` at the root installs every workspace; `npm test` runs every workspace's tests and
`npm run check` everything CI does. On your own computer both take turns with any other check running and keep to the
memory that is free (`scripts/guard.mjs`).
