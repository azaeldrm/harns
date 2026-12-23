import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { logo } from "../app/modules/harns-phone/pi/logo.js";

const root = fileURLToPath(new URL("..", import.meta.url)), pi = path.join(root, "app/modules/harns-phone/pi");
const json = (file) => JSON.parse(fs.readFileSync(file, "utf8"));

test("Pi's harns theme has the colours of the app's", () => {
  const theme = json(path.join(pi, "themes/harns.json")), { colors, ansi, app } = json(path.join(root, "core/tokens/themes.json")).themes.harns;
  const known = new Set([...Object.values(colors), ...ansi, app.codeBg]);
  for (const [name, value] of Object.entries(theme.vars)) assert.ok(known.has(value), `${name}: ${value}`);
  for (const [name, value] of Object.entries(theme.colors)) assert.ok(value in theme.vars || name === "toolErrorBg", `${name}: ${value}`);
});

test("the terminal's logo has the app's panels, and every line is as wide as asked", () => {
  const layers = (file) => [...fs.readFileSync(path.join(root, file), "utf8").matchAll(/\{ at: \[.*\}/g)].map(([line]) => line);
  assert.equal(layers("app/src/ui/motion/Logo.tsx").length, 5);
  assert.deepEqual(layers("app/modules/harns-phone/pi/logo.js"), layers("app/src/ui/motion/Logo.tsx"));
  for (const line of logo(20)) assert.equal(line.replace(/\x1b\[[\d;]*m/g, "").length, 20); // eslint-disable-line no-control-regex
});

/** A phone's folder with a stand-in for npm, which leaves what it was asked and a Pi where npm would put it. */
function phone(t) {
  const at = fs.mkdtempSync(path.join(os.tmpdir(), "harns-pi-"));
  t.after(() => fs.rmSync(at, { recursive: true, force: true }));
  const own = path.join(at, "home/.local"), npm = path.join(at, "usr/lib/node_modules/npm/bin"), look = path.join(at, "usr/share/harns-pi");
  for (const dir of [path.join(own, "bin"), npm, look]) fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(path.join(pi, "give.mjs"), path.join(look, "give.mjs"));
  fs.writeFileSync(path.join(npm, "npm-cli.js"), `const fs = require("fs"); fs.appendFileSync(${JSON.stringify(path.join(at, "asked"))}, process.argv.slice(2).join(" ") + "\\n");
    if (process.env.FAIL) process.exit(1); fs.writeFileSync(process.env.npm_config_prefix + "/bin/pi", "harns's");`);
  const settings = path.join(at, "home/.pi/agent/settings.json"), record = path.join(at, "pi-given");
  return {
    settings, record, command: path.join(own, "bin/pi"),
    asked: () => (fs.existsSync(path.join(at, "asked")) ? fs.readFileSync(path.join(at, "asked"), "utf8").trim().split("\n") : []),
    give: (env = {}) => execFileSync(process.execPath, [path.join(look, "give.mjs"), record], { stdio: "ignore", env: { HOME: path.join(at, "home"), PREFIX: path.join(at, "usr"), npm_config_prefix: own, ...env } }),
    write(text) { fs.mkdirSync(path.dirname(settings), { recursive: true }); fs.writeFileSync(settings, text); },
  };
}

test("the first start installs Pi with npm, offline, and turns on harns's look; later ones change nothing", (t) => {
  const p = phone(t);
  p.give();
  assert.equal(p.asked().length, 1);
  assert.match(p.asked()[0], /^install -g --offline .*\/usr\/share\/harns-pi\/pi\.tgz$/);
  assert.deepEqual(json(p.settings), { packages: ["../../../usr/share/harns-pi"], theme: "harns" });
  fs.rmSync(p.command);
  p.write("{}");
  p.give();
  assert.equal(p.asked().length, 1);
  assert.equal(fs.existsSync(p.command), false);
  assert.deepEqual(json(p.settings), {});
});

test("a Pi, theme and packages the person had are kept, and settings that can't be read aren't touched", (t) => {
  const p = phone(t);
  fs.writeFileSync(p.command, "theirs");
  p.write(JSON.stringify({ theme: "light", packages: [{ source: "npm:x" }], defaultModel: "m" }));
  p.give();
  assert.deepEqual(p.asked(), []);
  assert.deepEqual(json(p.settings), { theme: "light", packages: [{ source: "npm:x" }, "../../../usr/share/harns-pi"], defaultModel: "m" });
  const q = phone(t);
  q.write("{ broken");
  q.give();
  assert.equal(fs.readFileSync(q.settings, "utf8"), "{ broken");
});

test("an install that failed or was cut short is done again at the next start", (t) => {
  const p = phone(t);
  assert.throws(() => p.give({ FAIL: "1" }));
  assert.equal(fs.readFileSync(p.record, "utf8"), "installing");
  fs.writeFileSync(p.command, "half");
  p.give();
  assert.equal(fs.readFileSync(p.command, "utf8"), "harns's");
  assert.equal(fs.readFileSync(p.record, "utf8"), "done");
});
