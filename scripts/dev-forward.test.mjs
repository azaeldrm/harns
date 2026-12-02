import { test } from "node:test";
import assert from "node:assert/strict";
import { FORWARDS } from "./dev-forward.mjs";

test("forwards the three homelab machines on the ports the app's debug endpoint map uses", () => {
  assert.deepEqual(FORWARDS.map((f) => [f.port, f.host, f.target]),
    [[2201, "homelab", 22], [2202, "homelab-compute", 22], [2203, "homelab-media", 22]]);
});
test("every forwarded port is at least 1024 (the cloud device can't reach lower ones)", () => {
  for (const f of FORWARDS) assert.ok(f.port >= 1024);
});
