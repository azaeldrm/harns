import { fadeEdges, fadesChanged } from "../layouts/harns/mods/machine-sidebar/scroll.js";

let failed = 0;
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : `: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`}`);
  if (!ok) failed++;
};

check("short list shows neither fade", fadeEdges(0, 400, 600), [false, false]);
check("top of tall list shows only bottom fade", fadeEdges(0, 1200, 600), [false, true]);
check("middle of tall list shows both fades", fadeEdges(200, 1200, 600), [true, true]);
check("bottom of tall list shows only top fade", fadeEdges(600, 1200, 600), [true, false]);

check("mid-list scroll down does not request a redraw", fadesChanged([true, true], 200, 1200, 600, -40), false);
check("mid-list scroll up does not request a redraw", fadesChanged([true, true], 200, 1200, 600, 40), false);
check("unchanged resize does not request a redraw", fadesChanged([false, true], 0, 1200, 600, 0), false);
check("initial layout after first frame requests a redraw when list overflows", fadesChanged([false, false], 0, 1200, 600, 0), true);
check("leaving the top edge requests a redraw", fadesChanged([false, true], 0, 1200, 600, -40), true);
check("reaching the top edge requests a redraw", fadesChanged([true, true], 20, 1200, 600, 40), true);
check("reaching the bottom edge requests a redraw", fadesChanged([true, true], 580, 1200, 600, -40), true);
check("leaving the bottom edge requests a redraw", fadesChanged([true, false], 600, 1200, 600, 40), true);
check("already-updated handle position crossing an edge requests a redraw", fadesChanged([false, true], 40, 1200, 600, -40), true);

process.exit(failed ? 1 : 0);
