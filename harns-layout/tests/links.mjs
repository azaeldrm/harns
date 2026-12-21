import { stage } from "./stage.mjs";
const s = stage();
const { fileLink, fileLinks, isImagePath } = await s.load("model/links.js");
let failed = 0;
const check = (got, want, what) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(`${ok ? "PASS" : "FAIL"} ${what}${ok ? "" : `: got ${JSON.stringify(got)}`}`);
  if (!ok) failed++;
};
const kb = "/srv/hilltop/docker/syncthing/data/obsidian-vault/Knowledge Base/ripple";
check(fileLink("/srv/work/ripple/BACKLOG.md", "/home/amber"), "/srv/work/ripple/BACKLOG.md", "an absolute path as written");
check(fileLink(`<${kb}/BACKLOG.md:188>`, "/srv/work/ripple"), `${kb}/BACKLOG.md`, "angle brackets and a line after a colon are dropped");
check(fileLink(`${kb.replace(/ /g, "%20")}/0.6.0/STORY.md:551:3`, null), `${kb}/0.6.0/STORY.md`, "an encoded space, a line and column");
check(fileLink("STORY.md", "/srv/work/ripple"), "/srv/work/ripple/STORY.md", "a relative path is in the session's folder");
check(fileLink("./docs/../BACKLOG.md#L12", "/srv/work/ripple/"), "/srv/work/ripple/BACKLOG.md", "dots and an anchor");
check(fileLink("file:///srv/work/ripple/BACKLOG.md", null), "/srv/work/ripple/BACKLOG.md", "a file URL");
check(fileLink("file:///C:/Users/me/notes.md", null), "C:/Users/me/notes.md", "a Windows file URL");
check(fileLink("C:\\Users\\me\\notes.md:4", null), "C:/Users/me/notes.md", "a Windows path");
check(fileLink("notes.md", "C:\\Users\\me"), "C:/Users/me/notes.md", "relative to a Windows folder");
check([fileLink("https://herdr.dev", "/x"), fileLink("mailto:a@b.c", "/x"), fileLink("#top", "/x"), fileLink("STORY.md", ""), fileLink("docs/", "/x")],
  [null, null, null, null, null], "web addresses, anchors, folders and a relative path with no folder aren't files");
const reply = "Files: [STORY.md](</srv/kb/ripple/0.8.2/STORY.md>) and [`BACKLOG.md`](/srv/work/ripple/BACKLOG.md:1), "
  + "again [here](/srv/work/ripple/BACKLOG.md:40), ![shot](docs/shot.png), [site](https://herdr.dev) and [notes](docs/notes.md).";
check(fileLinks(reply), [
  { name: "STORY.md", url: "</srv/kb/ripple/0.8.2/STORY.md>" },
  { name: "BACKLOG.md", url: "/srv/work/ripple/BACKLOG.md:1" },
  { name: "shot.png", url: "docs/shot.png", image: true },
  { name: "notes.md", url: "docs/notes.md" },
], "a reply's file and image links, each once, without web links");
check(fileLinks("Here's the grid:\n`/tmp/claude-1000/s/123/scratchpad/authors-grid2.png`\nand bare /tmp/other.webp, not `icon.svg`, `![alt](url)`, `/tmp/.../authors-grid2.png`, https://example.com/a/b.png or ![web](https://example.com/c.jpg)"), [
  { name: "authors-grid2.png", url: "/tmp/claude-1000/s/123/scratchpad/authors-grid2.png", image: true },
  { name: "other.webp", url: "/tmp/other.webp", image: true },
], "backticked and bare absolute image paths are extracted while inline code examples, ellipsis placeholders, bare filenames and web images are skipped");
check(fileLinks("Look at `docs/ui/shot.png` and `/srv/Knowledge Base/my shot.jpeg`"), [
  { name: "shot.png", url: "docs/ui/shot.png", image: true },
  { name: "my shot.jpeg", url: "/srv/Knowledge Base/my shot.jpeg", image: true },
], "relative backticked image paths and paths with spaces are extracted");
check(fileLink("~/Pictures/shot.png", "/srv/work/ripple"), "~/Pictures/shot.png", "tilde paths stay home-anchored instead of joining cwd");
check(fileLinks("Check `~/Pictures/shot.png`, `/tmp/…/shot.png`, `shots/*.png`, `/tmp/<id>/grid.png`, `/tmp/{name}/a.png`, `$HOME/Pictures/b.png`"), [
  { name: "shot.png", url: "~/Pictures/shot.png", image: true },
], "tilde image paths are kept while unicode ellipsis, globs, template placeholders and env vars are skipped");
check([isImagePath("a.png"), isImagePath("A.JPEG"), isImagePath("a.webp"), isImagePath("a.svg"), isImagePath("a.md")],
  [true, true, true, true, false], "isImagePath matches supported image extensions");
check(fileLinks("[a](a.md) [b](b.md) [c](c.md)", 2).map(f => f.name), ["a.md", "b.md"], "at most the limit");
check(fileLinks("no links here"), [], "a reply without links has none");
check(fileLinks("```md\n[a](a.md)\n/tmp/in-code.png\n```\n[b](b.md)").map(f => f.name), ["b.md"], "links and image paths in a code block are code");
process.exit(failed ? 1 : 0);
