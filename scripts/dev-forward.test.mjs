import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { BASE_PORT, MAX_MACHINES, forwardsFor } from "./dev-forward.mjs";

const script = fileURLToPath(new URL("./dev-forward.mjs", import.meta.url));

test("forwards configured machines on 2201+n matching the app's debug endpoint map", () => {
  assert.deepEqual(
    forwardsFor("devbox,devbox-gpu").map((f) => [f.port, f.host, f.target]),
    [[2201, "devbox", 22], [2202, "devbox-gpu", 22]],
  );
  assert.deepEqual(
    forwardsFor(" devbox , , devbox-gpu ").map((f) => [f.port, f.host, f.target]),
    [[2201, "devbox", 22], [2202, "devbox-gpu", 22]],
  );
});

test("every forwarded port is at least 1024 and below harns-test (2222)", () => {
  const maxList = Array.from({ length: MAX_MACHINES }, (_, i) => `devbox-${i + 1}`).join(",");
  const forwards = forwardsFor(maxList);
  assert.equal(forwards.length, MAX_MACHINES);
  assert.equal(forwards[0].port, BASE_PORT);
  for (const f of forwards) {
    assert.ok(f.port >= 1024);
    assert.ok(f.port < 2222);
  }
});

test("rejects unset, empty, or over-limit HARNS_DEV_MACHINES", () => {
  assert.throws(() => forwardsFor(""), /HARNS_DEV_MACHINES/);
  assert.throws(() => forwardsFor(" , "), /HARNS_DEV_MACHINES/);
  const tooMany = Array.from({ length: MAX_MACHINES + 1 }, (_, i) => `devbox-${i + 1}`).join(",");
  assert.throws(() => forwardsFor(tooMany), /at most 20/);
});

test("CLI exits 1 with a clear error when HARNS_DEV_MACHINES is unset", () => {
  const { HARNS_DEV_MACHINES: _ignored, ...env } = process.env;
  const r = spawnSync(process.execPath, [script], { env, encoding: "utf8" });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /HARNS_DEV_MACHINES/);
});
