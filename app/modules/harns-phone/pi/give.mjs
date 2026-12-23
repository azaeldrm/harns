/**
 * Gives the person their Pi on This phone's first start: `npm install -g` of the package harns brings, without a network,
 * then harns's header and colours in Pi's settings. Once: from then on Pi and its settings are theirs to update, change or
 * remove, so nothing of theirs is replaced and nothing they removed comes back.
 *
 * Usage: node give.mjs <file that records it>, with the environment of the phone's programs (core/Toolset.kt)
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const record = process.argv[2];
const { HOME, PREFIX, npm_config_prefix: own } = process.env;
const here = path.join(PREFIX, "share/harns-pi"); // not from this file: Node resolves the folder's other name, and the path below gets odd
const read = (file) => { try { return fs.readFileSync(file, "utf8"); } catch { return null; } };
const present = (file) => fs.lstatSync(file, { throwIfNoEntry: false }) !== undefined;

function installPi() {
  const cutShort = read(record) === "installing";
  if (!cutShort && [`${own}/lib/node_modules/@earendil-works/pi-coding-agent`, `${own}/bin/pi`].some(present)) return;
  fs.writeFileSync(record, "installing");
  const npm = path.join(PREFIX, "lib/node_modules/npm/bin/npm-cli.js");
  execFileSync(process.execPath, [npm, "install", "-g", "--offline", "--ignore-scripts", "--no-audit", "--no-fund", path.join(here, "pi.tgz")], { stdio: "inherit" });
}

function addLook() {
  const folder = path.join(HOME, ".pi/agent"), file = path.join(folder, "settings.json"), text = read(file);
  let settings = {};
  try { if (text?.trim()) settings = JSON.parse(text); } catch { return; } // Pi says what's wrong with it; it isn't ours to repair
  const source = path.relative(folder, here);
  const packages = settings.packages ?? [];
  if (!packages.some((p) => (p.source ?? p) === source)) settings.packages = [...packages, source];
  settings.theme ??= "harns";
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(`${file}.new`, `${JSON.stringify(settings, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(`${file}.new`, file);
}

if (read(record) !== "done") {
  installPi();
  addLook();
  fs.writeFileSync(record, "done");
}
