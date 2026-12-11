import { memoryBacking } from "@/storage/backing";
import { createDictationStore } from "./dictation";

it("keeps the last dictation's numbers across runs, drops removed models, and keeps nothing that was said", () => {
  const b = memoryBacking();
  expect(createDictationStore(b).getState().last).toBeNull();
  createDictationStore(b).getState().heard({ text: "a secret", model: "whisper", audioMs: 5_000, ms: 460, waitMs: 0, fellBack: false, processor: "CPU" });
  expect(createDictationStore(b).getState().last).toEqual({ model: "whisper", audioMs: 5_000, ms: 460, waitMs: 0, fellBack: false, processor: "CPU" });
  expect(JSON.stringify(b.dump())).not.toContain("secret");
  createDictationStore(b).getState().heard({ text: "another secret", model: "whisperNpu", audioMs: 11_000, ms: 3_200, waitMs: 0, fellBack: true, processor: "GPU" });
  expect(createDictationStore(b).getState().last).toEqual({ model: "whisperNpu", audioMs: 11_000, ms: 3_200, waitMs: 0, fellBack: true, processor: "GPU" });
  // older saved entries without fellBack still load cleanly
  b.set("lastDictation", JSON.stringify({ model: "whisper", audioMs: 4_000, ms: 1_200, waitMs: 0 }));
  expect(createDictationStore(b).getState().last).toEqual({ model: "whisper", audioMs: 4_000, ms: 1_200, waitMs: 0 });
  // saved entry from a removed model (hex) is ignored
  b.set("lastDictation", JSON.stringify({ model: "hex", audioMs: 5_000, ms: 460, waitMs: 0, fellBack: false }));
  expect(createDictationStore(b).getState().last).toBeNull();
  b.set("lastDictation", "{");
  expect(createDictationStore(b).getState().last).toBeNull();
});
