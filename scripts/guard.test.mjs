import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer } from "node:net";
import { test } from "node:test";
import { limitFor, turn, workersFor } from "./guard.mjs";

const GB = 1 << 30;
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const freePort = () => new Promise((resolve) => { const s = createServer().listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => resolve(port)); }); });

test("workers fit the free memory, whatever the cores", () => {
  assert.deepEqual([1, 3.5, 6, 14, 64].map((gb) => workersFor(gb * GB, 22)), [1, 1, 3, 13, 21]);
  assert.equal(workersFor(64 * GB, 4), 3, "and never more than a core each, with one left");
  assert.equal(workersFor(64 * GB, 1), 1);
});

test("a check's limit leaves memory for the rest, and enough for itself", () => {
  assert.deepEqual([1, 6, 14].map((gb) => limitFor(gb * GB) / GB), [2, 3, 11]);
});

test("one check runs at a time, and the next starts when it ends", async () => {
  const port = await freePort(), said = [];
  const first = await turn(port);
  let second = null;
  const waiting = turn(port, (text) => said.push(text)).then((done) => { second = done; });
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.equal(second, null);
  assert.deepEqual(said, [`Waiting for the check running in ${process.cwd()} to finish.`]);
  first();
  await waiting;
  second();
});

test("another program on the port isn't waited for", async () => {
  const other = createServer((socket) => { socket.on("error", () => {}); socket.write("220 something else\r\n"); });
  await new Promise((resolve) => other.listen(0, "127.0.0.1", resolve));
  (await turn(other.address().port))();
  await new Promise((resolve) => other.close(resolve));
});

test("every way of running the app's tests or the bundle is guarded", () => {
  for (const script of ["check", "test-all", "app-tests", "release-bundle"]) assert.match(read(`scripts/${script}.mjs`), /^await guard\(\);$/m, `${script}.mjs: on a laptop its workers can take all the memory`);
  assert.equal(JSON.parse(read("app/package.json")).scripts.test, "node ../scripts/app-tests.mjs");
  assert.match(read("app/jest.config.mjs"), /maxWorkers: workers\(\)/, "for a bare `npx jest` too");
});
