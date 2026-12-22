# AGENTS.md

harns: an Android app (`app/`, Expo and Kotlin modules) and herdr desktop layouts (`harns-layout/`) that show the coding
agents running on several machines through herdr-core (`hc`), and what both share (`core/`).

`npm run check` is the whole gate: lint, types, every test, the JVM modules and the release bundle. Its messages say how
to fix what they find.

## What the checks can't see

- **Generated copies:** edit `core/` and `harns-layout/src/`, then run `node core/scripts/bundle-readers.mjs` and
  `python3 harns-layout/scripts/package.py`. `core/bundles/`, the listings' `mods/` and `app/android/` are output.
- **Session readers** (`core/readers/`) run on the agent's machine every 1.5 s: continue from `--offset`, and start over
  only when what was already given has changed.
- **hc** runs a program without the login PATH and doesn't expand `~`. Its `finished` event has no `state`, and a status
  event nests it (`status.state`).
- **A live session** is keyed `machine/address@created` (`app/src/services/session-key.ts`): hc reuses addresses.
- **Harness commands** (`core/model/harnesses/builtin-commands.js`) are lists taken from the versions named there.
- **In the background** JS timers stop unless the `HarnsWatch` headless task is running.
- **Hoxus**, another app, calls harns through `app/modules/harns-bridge` and `app/src/services/bridge.ts` (contract: `docs/hoxus-bridge.md`): its methods,
  fields and error codes are a contract, so only add to them. A call may start JS without a screen (`app/index.ts`).
- `main` is published: herdr.dev lists `harns-layout/` from it. Keep each `RECIPE.md` in step with its code.
- The repository is public. In tests, docs, commit messages and screenshots use invented names (machines `hilltop` and
  `hilltop-compute`, user `amber`, project `ripple` in `/srv/work`), never a real machine, address, person or folder.
- Never write the `herdr-app` or `ovis-layout` hc documents, and never keep a password.

## Working here

- One focused pull request per change, stacked on an open one it depends on, its description ending with a Checks section.
  Merge one at a time, and before merging read the diff for stale code, docstrings and docs.
- Plans live in the Knowledge Base, linked as `.kb` (gitignored): `BACKLOG.md` and a folder per effort.
- A mission keeps its brief, log and results in `.local/missions/<name>`. Downloads, environments, builds, models and
  screen recordings go in `.local/scratch/<name>`, a plain folder rather than a link elsewhere. When it ends,
  `npm run clean:local -- --mission <name> --yes` removes its caches and recordings; without `--yes` it only lists.

Building, signing, voice and GPU work, the cloud emulator and herdr's drawing quirks: `docs/operations.md`.
