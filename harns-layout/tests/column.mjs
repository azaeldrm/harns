import { columnMetrics, packLines, pillWidth, COLUMN_MAX, MIN_PANE_WIDTH } from "../layouts/harns/mods/agent-chat/column.js";

let failed = 0;
const check = (name, ok, got = "") => {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : `: got ${JSON.stringify(got)}`}`);
  if (!ok) failed++;
};

const wide = columnMetrics(900);
check("wide panes cap at COLUMN_MAX with 24 px padding", wide.pad === 24 && wide.inner === COLUMN_MAX && wide.left === 80, wide);

const medium = columnMetrics(500);
check("medium panes fill available width minus 24 px padding and border", medium.pad === 24 && medium.inner === 450 && medium.left === 25, medium);

const narrow = columnMetrics(260);
check("narrow panes tighten padding to 12 px and measure at real width (not clamped to 280)", narrow.pad === 12 && narrow.inner === 234 && narrow.inner < 260 - 2 * narrow.pad, narrow);

const tight = columnMetrics(160);
check("very tight panes continue shrinking inner width so rows never collide", tight.pad === 12 && tight.inner === 134, tight);

const tiny = columnMetrics(60);
check("degenerate widths stay bounded at MIN_PANE_WIDTH", tiny.inner === MIN_PANE_WIDTH, tiny);

const footer = [
  { id: "model", w: pillWidth("gemini-4-neon-medium", 30), gap: 2 },
  { id: "effort", w: pillWidth("med", 30), gap: 2 },
  { id: "mode", w: pillWidth("Default", 30), gap: 2 },
  { id: "context", w: pillWidth("85% left", 124), gap: 10 },
];
check("footer fits on one line in a wide pane", packLines(footer, 600).length === 1);
const wrapped = packLines(footer, 260);
check("footer wraps cleanly onto multiple lines in a narrow pane", wrapped.length >= 2 && wrapped.every(l => l.at(-1).x + l.at(-1).w <= 260), wrapped);

process.exit(failed ? 1 : 0);
