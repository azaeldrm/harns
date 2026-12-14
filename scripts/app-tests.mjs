/** The app's Jest tests, guarded (guard.mjs); arguments go to Jest. How many workers it starts is in app/jest.config.mjs. */
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { guard } from "./guard.mjs";

await guard();
const app = fileURLToPath(new URL("../app/", import.meta.url));
const jest = createRequire(`${app}package.json`).resolve("jest/bin/jest");
process.exit(spawnSync(process.execPath, [jest, ...process.argv.slice(2)], { cwd: app, stdio: "inherit" }).status ?? 1);
