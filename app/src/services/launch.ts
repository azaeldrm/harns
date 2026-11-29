/**
 * The `line` that starts a program on a machine the way the person would from a terminal: through their login shell, so
 * PATH includes ~/.local/bin and the like (hc runs argv directly from its own environment, where `claude` and other
 * per-user installs aren't found). Each argument is single-quoted for the shell.
 */
export const shellQuote = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

/** A shell script run by the person's login shell (for machine.exec's `sh -c`). */
export const loginShell = (script: string) => `exec "\${SHELL:-/bin/sh}" -lc ${shellQuote(script)}`;

export function loginLine(argv: string[]): string {
  return loginShell(`exec ${argv.map(shellQuote).join(" ")}`);
}
