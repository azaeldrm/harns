import { div } from "gpui-kit";
import { appHome } from "herdr";
import { readdir } from "fs/promises";
import { themeMarks } from "./tones.js";

/**
 * Where a theme's own art is, for the themes THEME_MARKS lists, first to last: what's kept on this computer (gitignored),
 * then what harns ships. Both hold files named `<kind>-<theme id>`, and a kind neither has is harns's default. The kinds
 * are `agent` and `sub` (the sidebar's glyphs, SVGs drawn in currentColor), and `logo` and `home` (the logo in the
 * sidebar and on Home, each a WebP clip with a `.still.webp` for a Herdr that can't play it).
 */
const FOLDERS = ["mods/harns-chrome/local", "mods/harns-chrome/theme-art"];

/** The path of each piece of art by its file name; null until the folders are listed. */
let art = null;

/** How often the folders are listed again, in ms, so art added while Herdr is open shows without a restart. */
const LIST_EVERY = 5000;

/** Lists the art, and draws the view of `cx` again if it isn't what that view last drew; `seen` is that view's own. */
async function listArt(cx, seen) {
  const found = new Map();
  for (const folder of FOLDERS) {
    const names = await readdir(`${appHome()}/${folder}`).catch(() => []);
    for (const name of names) if (!found.has(name)) found.set(name, `${folder}/${name}`);
  }
  art = found;
  const paths = [...found.values()].sort().join();
  if (paths === seen.paths) return;
  seen.paths = paths;
  cx.notify();
}

/** Keeps the art listed for the view of `cx`: each view showing any calls this as it starts. */
export function readThemeArt(cx) {
  const seen = { paths: null };
  cx.spawn(cx => listArt(cx, seen));
  cx.timer.every(LIST_EVERY, cx => { cx.spawn(cx => listArt(cx, seen)); });
}

/**
 * What theme `t` shows for `kind`, `size` px wide: `own(path)` when it has art for it, a file ending in `ending`, else
 * `fallback()`; an empty box of that size in the moment before the art is listed.
 */
export function themeArt(t, kind, ending, size, own, fallback) {
  if (!art) return div().size(size).flex_none();
  const path = art.get(`${kind}-${themeMarks(t).id}${ending}`);
  return path ? own(path) : fallback();
}
