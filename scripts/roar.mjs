/**
 * Whether the checks run without Roar: only in CI, which can't fetch it (a private repository, linked beside harns), so
 * the steps that import it are skipped there. On a computer nothing is skipped: without Roar those steps fail.
 */
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL("../node_modules/roar/dist/index.js", import.meta.url));

export const withoutRoar = (env = process.env, built = existsSync(here)) => Boolean(env.CI) && !built;

/** The log's line for a skipped step; GitHub also shows it on the run's page. */
export const skipNote = (step) => `::warning title=Skipped without Roar::${step} did not run: Roar isn't on this computer (docs/operations.md, CI). Run npm run check where it is.`;
