import { memoryBacking } from "@/storage/backing";
import { createDictationStore } from "./dictation";

it("keeps the last dictation's numbers across runs, migrates retired model ids, drops fallbackModel, and keeps nothing that was said", () => {
  const b = memoryBacking();
  expect(createDictationStore(b).getState().last).toBeNull();
  createDictationStore(b).getState().heard({ text: "a secret", model: "whisper", audioMs: 5_000, ms: 460, waitMs: 0, fellBack: false, processor: "CPU" });
  expect(createDictationStore(b).getState().last).toEqual({ model: "whisper", audioMs: 5_000, ms: 460, waitMs: 0, fellBack: false, processor: "CPU" });
  expect(JSON.stringify(b.dump())).not.toContain("secret");

  createDictationStore(b).getState().heard({ text: "another secret", model: "cohere2b", audioMs: 11_000, ms: 1_035, waitMs: 0, fellBack: false, processor: "NPU" });
  expect(createDictationStore(b).getState().last).toEqual({ model: "cohere2b", audioMs: 11_000, ms: 1_035, waitMs: 0, fellBack: false, processor: "NPU" });

  // older saved entries without fellBack still load cleanly
  b.set("lastDictation", JSON.stringify({ model: "whisper", audioMs: 4_000, ms: 1_200, waitMs: 0 }));
  expect(createDictationStore(b).getState().last).toEqual({ model: "whisper", audioMs: 4_000, ms: 1_200, waitMs: 0 });

  // retired model ids map to current ids and fallbackModel is dropped
  b.set("lastDictation", JSON.stringify({ model: "whisperNpu", audioMs: 11_000, ms: 3_200, waitMs: 0, fellBack: true, processor: "GPU" }));
  expect(createDictationStore(b).getState().last).toEqual({ model: "whisper", audioMs: 11_000, ms: 3_200, waitMs: 0, fellBack: true, processor: "GPU" });

  b.set("lastDictation", JSON.stringify({ model: "cohere2bNpu", audioMs: 11_000, ms: 3_200, waitMs: 0, fellBack: true, processor: "GPU", fallbackModel: "whisper" }));
  expect(createDictationStore(b).getState().last).toEqual({ model: "cohere2b", audioMs: 11_000, ms: 3_200, waitMs: 0, fellBack: true, processor: "GPU" });
  expect(JSON.parse(b.getString("lastDictation")!)).not.toHaveProperty("fallbackModel");

  b.set("lastDictation", JSON.stringify({ model: "hex", audioMs: 5_000, ms: 460, waitMs: 0, fellBack: false, processor: "NPU" }));
  expect(createDictationStore(b).getState().last).toEqual({ model: "whisper", audioMs: 5_000, ms: 460, waitMs: 0, fellBack: false, processor: "NPU" });

  // unknown model ids and invalid JSON are ignored
  b.set("lastDictation", JSON.stringify({ model: "parrot", audioMs: 5_000, ms: 460, waitMs: 0 }));
  expect(createDictationStore(b).getState().last).toBeNull();
  b.set("lastDictation", "{");
  expect(createDictationStore(b).getState().last).toBeNull();
});
