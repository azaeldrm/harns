import { shared } from "herdr";
import { contextText as wordsFor, healthFill as fillFor } from "./context-use.js";

/** Whether harns's Settings (Sidebar → Context bar) chose the health bar: the context left, draining, over what's used. */
export const healthBars = () => shared("harness.context-bar") === "health";

/** The health bar for `used`, as core reads it (context-use.js), when harns's Settings chose it; else null. */
export const healthFill = (t, used) => fillFor(t, used, healthBars());

/** The context as words, as core reads it: "62% left" with the health bar, "38% used" without. */
export const contextText = used => wordsFor(used, healthBars());
