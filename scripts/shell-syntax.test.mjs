// Every repo shell script (dev tooling and cloud flows) at least parses.
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

const root = fileURLToPath(new URL("..", import.meta.url));
const dirs = ["scripts", "app/scripts", "app/e2e", "dev/test-sshd"];
for (const d of dirs) {
  for (const f of readdirSync(join(root, d)).filter((n) => n.endsWith(".sh"))) {
    test(`${d}/${f} parses`, () => {
      const r = spawnSync("bash", ["-n", join(root, d, f)]);
      assert.equal(r.status, 0, String(r.stderr));
    });
  }
}
