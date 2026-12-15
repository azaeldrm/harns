import {
  COPY_BUTTON,
  COPY_GAP,
  COPY_LINE_GAP,
  COPY_ROW_H,
  chipWidth,
  fileChipInLines,
  packCopyRow,
} from "../layouts/harns/mods/agent-chat/copy-row.js";

let failed = 0;
const check = (name, ok, got = "") => {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : `: got ${JSON.stringify(got)}`}`);
  if (!ok) failed++;
};

const files = [
  { name: "compact.js", url: "file:///a/compact.js" },
  { name: "AgentScreen.tsx", url: "file:///a/AgentScreen.tsx" },
  { name: "compose.ts", url: "file:///a/compose.ts" },
  { name: "main.js", url: "file:///a/main.js" },
];
const row = { kind: "copy", text: "ok", files, stats: { secs: 445, out: 10200, tps: 31 } };

const wide = packCopyRow(row, 900);
check("everything stays on one line when it fits", wide.length === 1 && wide[0].length === 8, wide.length);
check("first chip sits past the copy button and gap", wide[0][1].x === COPY_BUTTON + COPY_GAP, wide[0][1]);

const medium = packCopyRow(row, 680);
check("stats that would overflow spill onto a second line", medium.length === 2, medium.map(l => l.length));
check("every line stays within the column width", medium.every(l => l.at(-1).x + l.at(-1).w <= 680), medium);
check("first item on the spilled line starts at x = 0 with no leading gap", medium[1][0].x === 0 && medium[1][0].gap === 0, medium[1][0]);

const narrow = packCopyRow(row, 320);
check("file chips themselves spill across lines in a narrow pane", narrow.length >= 3 && narrow[1].some(i => i.kind === "file"), narrow.map(l => l.map(i => i.kind)));
const firstOnLine2 = narrow[1].find(i => i.kind === "file");
check("clicking a chip on line 1 finds it by x and y", fileChipInLines(narrow, narrow[0][1].x + 5, 10)?.name === "compact.js");
check("clicking a chip on line 2 finds it by x and y", fileChipInLines(narrow, firstOnLine2.x + 5, COPY_ROW_H + COPY_LINE_GAP + 10)?.name === firstOnLine2.file.name);
check("clicking in the vertical gap between lines hits nothing", fileChipInLines(narrow, firstOnLine2.x + 5, COPY_ROW_H + 2) === null);
check("clicking the copy button hits no file chip", fileChipInLines(narrow, 8, 10) === null);
check("chipWidth still caps long filenames at 180 px", chipWidth("VeryLongComponentFileNameThatShouldTruncate.tsx") === 180);

process.exit(failed ? 1 : 0);
