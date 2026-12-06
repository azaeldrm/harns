#!/usr/bin/env node
/**
 * Enforces harns's "no comments in code, only docstrings" rule (harns-layout/AGENTS.md) over the code the desktop
 * layout ships: harns-layout's sources, scripts and tests, and core/, whose code package.py copies into the mods. In
 * JavaScript only `/** *\/` docstrings may stand; `//` and plain `/* *\/` comments fail. In Python only docstrings,
 * a first-line shebang or coding line, and markers code reads (`# harns: ...`) may stand. Vendored and generated
 * folders are skipped. Prints each comment found as `path:line: text` and exits 1 when there are any.
 * Usage: node scripts/lint-comments.mjs [path ...] (default: the folders above).
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join, relative, extname } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const SCOPE = ["harns-layout/src", "harns-layout/scripts", "harns-layout/tests", "core"];
const SKIP = new Set(["node_modules", "vendor", "bundles", "__pycache__", ".git", "fixtures", "orbs"]);
const JS = new Set([".js", ".mjs", ".cjs"]);

/** Every .js, .mjs, .cjs and .py file under `path`, leaving out vendored, generated and fixture folders. */
function files(path) {
  const st = statSync(path);
  if (st.isFile()) return [path];
  return readdirSync(path).flatMap(name => SKIP.has(name) ? [] : files(join(path, name)))
    .filter(f => JS.has(extname(f)) || extname(f) === ".py");
}

const REGEX_AFTER = new Set(["return", "typeof", "instanceof", "in", "of", "new", "delete", "void", "throw", "case", "do", "else", "yield", "await"]);

/**
 * The comments in JavaScript source `src` that aren't docstrings, as [{ line, text }]: a small lexer that walks strings,
 * template literals (with their `${}` nesting) and regular expressions, so a `//` inside one of them never counts.
 */
export function jsComments(src) {
  const out = [];
  let i = 0, line = 1, prev = "";
  const braces = [];
  const n = src.length;
  const count = (a, b) => { for (let k = a; k < b; k++) if (src[k] === "\n") line++; };
  const template = () => {
    while (i < n) {
      const c = src[i];
      if (c === "\\") { count(i, i + 2); i += 2; continue; }
      if (c === "`") { i++; return; }
      if (c === "$" && src[i + 1] === "{") { i += 2; braces.push("t"); return "open"; }
      if (c === "\n") line++;
      i++;
    }
  };
  if (src.startsWith("#!")) { while (i < n && src[i] !== "\n") i++; }
  while (i < n) {
    const c = src[i], d = src[i + 1];
    if (c === "\n") { line++; i++; continue; }
    if (/\s/.test(c)) { i++; continue; }
    if (c === "/" && d === "/") {
      const end = src.indexOf("\n", i);
      out.push({ line, text: src.slice(i, end < 0 ? n : end).trim() });
      i = end < 0 ? n : end;
      continue;
    }
    if (c === "/" && d === "*") {
      const end = src.indexOf("*/", i + 2);
      const stop = end < 0 ? n : end + 2;
      const body = src.slice(i, stop);
      if (!(body.startsWith("/**") && body !== "/**/")) out.push({ line, text: body.split("\n")[0].trim() });
      count(i, stop);
      i = stop;
      continue;
    }
    if (c === "'" || c === '"') {
      i++;
      while (i < n && src[i] !== c) { if (src[i] === "\\") i++; else if (src[i] === "\n") line++; i++; }
      i++; prev = "str"; continue;
    }
    if (c === "`") { i++; template(); prev = "str"; continue; }
    if (c === "}" && braces.at(-1) === "t") { braces.pop(); i++; template(); prev = "str"; continue; }
    if (c === "{") { braces.push("b"); i++; prev = "{"; continue; }
    if (c === "}") { braces.pop(); i++; prev = "}"; continue; }
    if (c === "/") {
      const regex = prev === "" || (!/^[\w$)\]]$/.test(prev.at(-1)) && prev !== "str" && prev !== "}") || REGEX_AFTER.has(prev);
      if (regex) {
        i++;
        let cls = false;
        while (i < n && src[i] !== "\n") {
          const r = src[i];
          if (r === "\\") { i += 2; continue; }
          if (r === "[") cls = true; else if (r === "]") cls = false; else if (r === "/" && !cls) break;
          i++;
        }
        i++;
        while (i < n && /[a-z]/i.test(src[i])) i++;
        prev = "str";
        continue;
      }
      i++; prev = "/"; continue;
    }
    if (/[\w$]/.test(c)) {
      let j = i;
      while (j < n && /[\w$]/.test(src[j])) j++;
      prev = src.slice(i, j); i = j; continue;
    }
    prev = c; i++;
  }
  return out;
}

const PY_CHECK = String.raw`
import io, json, sys, tokenize
out = {}
for path in sys.argv[1:]:
    found = []
    try:
        src = open(path, encoding="utf-8").read()
        for tok in tokenize.generate_tokens(io.StringIO(src).readline):
            if tok.type != tokenize.COMMENT: continue
            text, line = tok.string, tok.start[0]
            if line <= 2 and (text.startswith("#!") or "coding" in text): continue
            if text.startswith("# harns:"): continue
            found.append([line, text])
    except (tokenize.TokenError, SyntaxError, IndentationError) as e:
        found.append([0, "could not read: %s" % e])
    if found: out[path] = found
print(json.dumps(out))
`;

/** The comments in Python files `paths`, by path, read with Python's own tokenizer (docstrings are strings to it). */
function pyComments(paths) {
  if (!paths.length) return {};
  const python = [["python3"], ["python"], ["py", "-3"]].find(([exe, ...args]) =>
    spawnSync(exe, [...args, "-c", "import sys; sys.exit(sys.version_info < (3,))"]).status === 0);
  if (!python) { console.error("lint-comments: no Python 3 to read the .py files with"); process.exit(1); }
  const r = spawnSync(python[0], [...python.slice(1), "-c", PY_CHECK, ...paths], { encoding: "utf8", maxBuffer: 64 << 20 });
  if (r.status !== 0) { console.error(r.stderr); process.exit(1); }
  return JSON.parse(r.stdout);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const targets = (process.argv.length > 2 ? process.argv.slice(2) : SCOPE.map(p => join(root, p))).flatMap(files);
  const problems = [];
  for (const f of targets.filter(f => JS.has(extname(f)))) {
    for (const c of jsComments(readFileSync(f, "utf8"))) problems.push(`${relative(root, f)}:${c.line}: ${c.text}`);
  }
  for (const [f, found] of Object.entries(pyComments(targets.filter(f => extname(f) === ".py")))) {
    for (const [line, text] of found) problems.push(`${relative(root, f)}:${line}: ${text}`);
  }
  if (problems.length) {
    console.log(problems.join("\n"));
    console.log(`\n${problems.length} comment${problems.length === 1 ? "" : "s"} in code: turn each into a docstring or drop it (harns-layout/AGENTS.md, Conventions).`);
    process.exit(1);
  }
  console.log(`No comments in code: ${targets.length} files checked.`);
}
