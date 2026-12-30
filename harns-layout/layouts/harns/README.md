# harns

The coding agents on all your machines, in one [Herdr](https://herdr.dev) window: see which ones need you, read them as
a chat or open their terminal, and keep an eye on your quota.

![harns](preview.png)

## What you get

- **Every machine in one sidebar.** Each machine lists its agents and their sub-agents, with status, folder, branch and
  context used. Collapse a machine to keep only the agents that need you or finished unseen in view, or turn this off
  in harns's Settings. Right-click to start, message, interrupt or close one.
- **A chat for every agent.** Claude Code, Codex, Pi, OpenCode, Hermes and Antigravity read as a conversation, with
  Mermaid diagrams drawn. Their live terminal is one click away.
- **Home.** Type the first message, pick a machine, folder and agent, and it starts there.
- **Past sessions.** Every machine's closed sessions, searchable; a click reopens one where it ran.
- **Quota and usage.** Claude Code, Codex and Antigravity limits in the status bar, and a Stats panel with today's
  tokens, a year of activity and the models used.
- **Files, Changes and an Android emulator** beside each agent (the emulator on Windows and Linux); Markdown files
  open rendered.
- **Your colors.** On Omarchy it wears the desktop's theme; elsewhere, harns's own.
- **On your phone too.** [harns for Android](../../../app/) shows the same agents.

## Install

Needs the Herdr app, and Python 3 on each machine. Ask your agent:

```
Read ~/.config/herdr-app/AGENTS.md, then add this layout: herdr.dev/layouts/azaeldrm/harns--harns-layout--layouts--harns
```

Or, from a clone of this repository, run `harns-layout/install.sh` (on Windows, `python harns-layout/scripts/install.py`).
`ctrl-shift-l` switches back to your own layout.

## More

- [Every feature](../../README.md#features), keys and settings.
- [RECIPE.md](RECIPE.md): the brief an agent builds harns from.
