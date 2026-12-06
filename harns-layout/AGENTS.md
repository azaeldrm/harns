# harns-layout

- Logic lives in modules that take herdr's functions as arguments, so tests run without the app.
- Settings and state keys (`harness.*`, `herdr-chat.*`) keep their names. Rename a mod through `RENAMED` in
  `scripts/install.py`, which carries saved state and key bindings over.
- Name a mod `harns-*` if it's only used inside harns, and by what it does if it ships alone.
- Show a design choice first, as a throwaway preview dialog in `~/.config/herdr-app/mods/`, then remove it.
- A docstring says a function's purpose in full sentences. What it can't hold goes in `RECIPE.md` or the commit message.
