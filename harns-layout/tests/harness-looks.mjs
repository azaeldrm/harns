import { rmSync, writeFileSync } from "fs";
import { join } from "path";
import { stage } from "./stage.mjs";
const s = stage();
const { looksPath, parseHarnessLooks, refreshHarnessLooks, lookFor } = await s.load("harness-looks.js");
const perplexity = (await s.load("harnesses/perplexity.js")).default;
let failed = 0;
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : `: got ${JSON.stringify(got)}`}`);
  if (!ok) failed++;
};

const file = join(s.home, "harness-looks.json");
check("the override file lives in herdr-app's home", looksPath(), file);
check("a partial override keeps only known fields, normalized to lower-case",
  parseHarnessLooks(JSON.stringify({ perplexity: { accent: "#AABBCC", bubble: "#123" }, goose: { accent: "#112233" } })),
  { perplexity: { accent: "#aabbcc" } });
check("non-object JSON and invalid fields are ignored",
  [parseHarnessLooks("[]"), parseHarnessLooks("{"), parseHarnessLooks('{"perplexity":{"accent":7,"done":"red","extra":"#112233"}}')],
  [{}, {}, {}]);
check("without a file a harness keeps its exact built-in look", lookFor(perplexity), perplexity.look);

writeFileSync(file, JSON.stringify({ perplexity: { accent: "#AABBCC" } }));
check("reading a new file reports a change", await refreshHarnessLooks(), true);
check("a partial override leaves the other built-in colours alone",
  lookFor(perplexity), { ...perplexity.look, accent: "#aabbcc" });
check("the same file text does not report a change again", await refreshHarnessLooks(), false);

writeFileSync(file, JSON.stringify({ perplexity: { done: "#112233" }, claude: { accent: "#445566" }, opencode: { accent: "bad" } }));
check("rewriting the file reports a change", await refreshHarnessLooks(), true);
check("changing one field replaces only that field", lookFor(perplexity), { ...perplexity.look, done: "#112233" });
check("an unknown alias or bad colour changes nothing", lookFor({ id: "claude", look: { accent: "#111111" } }).accent, "#111111");

writeFileSync(file, "not json");
check("a broken file reports a change and falls back to built-ins", [await refreshHarnessLooks(), lookFor(perplexity)], [true, perplexity.look]);

rmSync(file, { force: true });
check("removing the file reports a change and restores the built-ins", [await refreshHarnessLooks(), lookFor(perplexity)], [true, perplexity.look]);

process.exit(failed ? 1 : 0);
