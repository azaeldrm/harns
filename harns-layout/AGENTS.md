# harns-layout

- Logic lives in modules that take herdr's functions as arguments, so tests run without the app.
- Settings and state keys (`harness.*`, `herdr-chat.*`) keep their names. Rename a mod through `RENAMED` in
  `scripts/install.py`, which carries saved state and key bindings over.
- Show a design choice as a throwaway preview before building it.
