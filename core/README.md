# @harns/core

Shared by [`harns-layout`](../harns-layout) (the herdr desktop layout) and [`app`](../app) (harns for Android).

| Folder | What |
|---|---|
| `readers/` | Session readers (Python, standard library only), joined in `manifest.json` order and run on each machine with `python3 -c` through hc (full set cached locally; remote/bundled subsets for `poll`, `skills`, and `daemon`). They read each harness's sessions incrementally and print a line protocol |
| `scripts/` | Other scripts run on machines: `past_sessions.py` |
| `probes/` | Machine and account probes (`probes.js`) and GPU vendors (`gpus.js`) |
| `model/` | Pure JS: transcript folding and prompts (`chat/`), past sessions and snapshots (`sidebar/`), session titles, tones and range colours, hashing and `workState`, token usage (with its Python), the stats parts both platforms show (`stats-parts.js`), turns |
| `icons/` | The harns icon set (24 px grid, Lucide-style); `icons/app/` holds icons only the phone uses |
| `orbs/thinking-orbs/` | The vendored thinking-orbs engine (MIT), pinned in harns-layout's package.json |
| `tokens/themes.json` | Monochrome, harns and Lively, mirroring the desktop theme files, plus the phone's own values and its E Ink theme |

Nothing here imports `herdr` or `gpui-kit`; the layout's `scripts/package.py` copies each file a mod uses into that mod.
