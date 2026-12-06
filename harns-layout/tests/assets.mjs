import { existsSync, readdirSync, readFileSync, statSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..");
const ours = readdirSync(join(repo, "src")).filter(name => name !== "shared");
let failed = 0;
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : `: ${detail}`}`);
  if (!ok) failed++;
};
const scripts = dir => readdirSync(dir).flatMap(f => {
  const p = join(dir, f);
  return f === "vendor" ? [] : statSync(p).isDirectory() ? scripts(p) : f.endsWith(".js") ? [p] : [];
});

for (const listing of ["layouts/harns", "layouts/herdr-chat"]) {
  const mods = join(repo, listing, "mods");
  for (const mod of readdirSync(mods)) {
    const missing = [], elsewhere = [];
    for (const file of scripts(join(mods, mod))) {
      for (const [, owner, path] of readFileSync(file, "utf8").matchAll(/mods\/([a-z0-9-]+)\/([A-Za-z0-9_./-]+\.(?:svg|png|webp))/g)) {
        if (owner === mod) { if (!existsSync(join(mods, mod, path))) missing.push(path); }
        else if (ours.includes(owner)) elsewhere.push(`mods/${owner}/${path}`);
      }
    }
    check(`${listing}: ${mod} finds every picture it names`, missing.length === 0, [...new Set(missing)].join(", "));
    check(`${listing}: ${mod} names no picture in another of our mods`, elsewhere.length === 0, [...new Set(elsewhere)].join(", "));
  }
}

/** A WebP's or PNG's width in pixels. */
const widthOf = file => {
  const b = readFileSync(file);
  if (file.endsWith(".png")) return b.readUInt32BE(16);
  const kind = b.toString("ascii", 12, 16);
  return kind === "VP8X" ? b.readUIntLE(24, 3) + 1 : kind === "VP8L" ? (b.readUInt32LE(21) & 0x3fff) + 1 : b.readUInt16LE(26) & 0x3fff;
};
const pictures = dir => readdirSync(dir, { recursive: true }).map(f => join(dir, f)).filter(f => /\.(webp|png)$/.test(f));
const wide = pictures(join(repo, "src")).filter(f => !(widthOf(f) <= 2048)).map(f => `${f} is ${widthOf(f)} px`);
check("no picture is over 2048 px wide (herdr draws a wider one narrower than the size it's given, so a sprite sheet drifts)", wide.length === 0, wide.join(", "));
process.exit(failed ? 1 : 0);
