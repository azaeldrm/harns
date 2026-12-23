/** Pi's startup header with the harns logo: which Pi this is and its keys beside it, or alone where both don't fit. */
/* eslint-disable import/no-unresolved -- Pi gives extensions these two */
import { VERSION, keyText, rawKeyHint } from "@earendil-works/pi-coding-agent";
import { truncateToWidth } from "@earendil-works/pi-tui";
import { logo } from "../logo.js";

const LOGO = 20, GAP = 2, TEXT = 16;

function header(theme) {
  const art = logo(LOGO);
  const text = () => [
    `${theme.bold(theme.fg("accent", "harns"))} ${theme.fg("dim", `Pi v${VERSION}`)}`,
    "",
    rawKeyHint(keyText("app.interrupt"), "interrupt"),
    rawKeyHint(keyText("app.clear"), "clear"),
    rawKeyHint(keyText("app.exit"), "exit"),
    rawKeyHint("/", "commands"),
    rawKeyHint("!", "bash"),
    rawKeyHint(keyText("app.tools.expand"), "more"),
  ];
  return {
    render(width) {
      const lines = text();
      if (width < 1 + LOGO + GAP + TEXT) return lines.map((line) => truncateToWidth(` ${line}`, width));
      const above = Math.floor((art.length - lines.length) / 2);
      return art.map((row, i) => truncateToWidth(` ${row}${" ".repeat(GAP)}${lines[i - above] ?? ""}`, width));
    },
    invalidate() {},
  };
}

export default function (pi) {
  pi.on("session_start", (_event, ctx) => {
    if (ctx.mode === "tui") ctx.ui.setHeader((_tui, theme) => header(theme));
  });
}
