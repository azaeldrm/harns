// The repository's own lint rules, run through the real config: blocks replace each other's options, so a rule can be
// written and never apply. Each is broken here on purpose.
// With CI=true typescript-eslint reads each file from disk once, so it would lint the real file instead of the code given here.
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { ESLint } from "eslint";

process.env.TSESTREE_SINGLE_RUN = "false";
const eslint = new ESLint({ cwd: fileURLToPath(new URL("..", import.meta.url)) });
const lint = async (filePath, code) => (await eslint.lintText(code, { filePath }))[0].messages;
const rules = async (file, code) => [...new Set((await lint(file, code)).map((m) => m.ruleId))];
const [service, model, mod] = ["app/src/services/launch.ts", "core/model/agents.js", "harns-layout/src/agent-chat/home.js"];

test("starting a program needs startIn", async () => {
  for (const params of ['{ argv: ["claude"] }', '{ ...startIn("~", []), cwd: "~" }'])
    assert.deepEqual(await rules(model, `export const run = (conn, startIn) => [startIn, conn.call("terminal.run", ${params})];\n`), ["no-restricted-syntax"], params);
  assert.deepEqual(await rules(model, 'export const run = (conn, startIn) => conn.call("terminal.run", { ...startIn("~", ["claude"]), no_parent: true });\n'), []);
});

test("no code writes an hc document", async () => {
  for (const file of [service, model]) assert.deepEqual(await rules(file, 'export const write = async (conn: any) => { await conn.call("doc.set", {}); };\n'.replace(file === model ? ": any" : "", "")), ["no-restricted-syntax"], file);
});

test("a trace call is guarded where it's made", async () => {
  const code = (guard) => `import { trace } from "@/dev/trace";\nexport const go = (on: boolean) => { if (${guard}) trace(\`on \${on}\`); };\n`;
  assert.deepEqual(await rules(service, code("on")), ["no-restricted-syntax"]);
  assert.deepEqual(await rules(service, code('on && (__DEV__ || process.env.EXPO_PUBLIC_HARNS_DEV === "1")')), []);
});

test("herdr's Buffer doesn't encode base64", async () => {
  assert.deepEqual(await rules(mod, 'export const text = bytes => bytes.toString("base64");\n'), ["no-restricted-syntax"]);
});

test("a promise nobody waits for is an error in the app, void or not", async () => {
  for (const call of ["work();", "void work();"])
    assert.deepEqual(await rules(service, `export const go = (work: () => Promise<void>) => { ${call} };\n`), ["@typescript-eslint/no-floating-promises"], call);
  assert.deepEqual(await rules(service, 'import { background } from "@/services/background";\nexport const go = (work: () => Promise<void>) => { background(work()); };\n'), []);
});

test("a component isn't written inside another", async () => {
  const screen = "app/src/ui/screens/MachineCardSheet.tsx";
  const code = (inner) => `import { Text } from "react-native";\n${inner}\n`;
  // declared after the return, as MachineCardSheet's were: react-hooks/static-components doesn't see these
  assert.deepEqual(await rules(screen, code("export function Card() {\n  return <Note />;\n  function Note() { return <Text>hi</Text>; }\n}")), ["react/no-unstable-nested-components"]);
  assert.deepEqual(await rules(screen, code("function Note() { return <Text>hi</Text>; }\nexport function Card() { return <Note />; }")), []);
});

test("Base64 goes through app/src/services/base64.ts", async () => {
  for (const code of ['export const d = (b: string) => atob(b);\n', 'export const t = (s: string) => decodeURIComponent(escape(s));\n'])
    assert.deepEqual(await rules(service, code), ["no-restricted-globals"], code);
  assert.deepEqual(await rules("app/src/services/base64.ts", 'export const d = (b: string) => atob(b);\n'), []);
});

test("hc's connection is typed once, from its schema", async () => {
  assert.deepEqual(await rules(service, "type Conn = { call(method: string, params: object): Promise<any> };\nexport const go = (c: Conn) => c.call(\"server.status\", {});\n"), ["no-restricted-syntax"]);
  assert.deepEqual(await rules(service, 'import type { HcConn } from "@/services/hc";\nexport const go = (c: HcConn) => c.call("server.status", {});\n'), []);
});

test("the app's own rules still apply where the connection rule is added", async () => {
  assert.deepEqual(await rules(service, 'export const write = async (conn: any) => { await conn.call("doc.set", {}); };\n'), ["no-restricted-syntax"]);
});
