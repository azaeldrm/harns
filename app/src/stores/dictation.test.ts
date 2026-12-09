import { memoryBacking } from "@/storage/backing";
import { createDictationStore } from "./dictation";

it("keeps the last dictation's numbers across runs, and nothing that was said", () => {
  const b = memoryBacking();
  expect(createDictationStore(b).getState().last).toBeNull();
  createDictationStore(b).getState().heard({ text: "a secret", model: "nano", audioMs: 5_000, ms: 460, waitMs: 0 });
  expect(createDictationStore(b).getState().last).toEqual({ model: "nano", audioMs: 5_000, ms: 460, waitMs: 0 });
  expect(JSON.stringify(b.dump())).not.toContain("secret");
  b.set("lastDictation", "{");
  expect(createDictationStore(b).getState().last).toBeNull();
});
