/**
 * harns-voice in unit tests: no on-phone model is downloaded, recording starts, and stop hears nothing.
 * `emit` plays an event (onLevel, onDownload) to the listeners.
 */
type Listener = (e: any) => void;
const listeners: Record<string, Set<Listener>> = {};

type Model = "whisper" | "whisperNpu" | "whisperSmall" | "nano" | "cohere2bNpu";
const SIZES = {
  whisper: 886_381_728,
  whisperNpu: 686_117_164, // ModelPin's (encoder.bin + encoder.onnx)
  whisperSmall: 269_751_136,
  nano: 527_797_280,
  cohere2bNpu: 2_309_195_392, // CohereNpu.encoder.size (2.15 GB single 30s bundle) + ModelPin.cohere2b.size (162 MB decoder-only GGUF)
};
/** A model's state as the native module says it: not downloaded, unless `o` says otherwise. */
export const modelOf = (model: Model, o: object = {}) => ({ model, status: "absent", percent: 0, problem: null, detail: null, needs: null, bytes: 0, size: SIZES[model], ...o });
/** The same, on the phone. */
export const readyModel = (model: Model) => modelOf(model, { status: "ready", percent: 100, bytes: SIZES[model] });
/** A model whose own files are installed, missing its shared dependency (e.g. whisperNpu after deleting Whisper). */
export const needsModel = (model: Model, needs: Model = "whisper", remaining = SIZES[needs]) =>
  modelOf(model, { status: "needs", percent: 0, needs, bytes: SIZES[model], size: remaining });
/** modelState with these models on the phone and no other (whisperNpu's absent size includes Whisper when that isn't ready). */
export const withReady = (...on: Model[]) => (model: Model) => (
  on.includes(model) ? readyModel(model)
    : model === "whisperNpu" && !on.includes("whisper") ? modelOf("whisperNpu", { size: SIZES.whisper + SIZES.whisperNpu })
      : modelOf(model)
);
/** What stop() resolves with for `text`. */
export const heard = (text: string, model: Model = "whisper", o: { fellBack?: boolean; processor?: "CPU" | "GPU" | "NPU"; fallbackModel?: Model | null } = {}) => ({ text, model, audioMs: 11_000, ms: 1_020, waitMs: 0, fellBack: false, processor: "GPU" as const, fallbackModel: null, ...o });

export const HarnsVoice = {
  npuSupported: jest.fn(() => false),
  gpuSupported: jest.fn(() => true),
  cohereHosted: jest.fn(() => false),
  start: jest.fn(async (_model: Model, _hints: string | null = null) => {}),
  stop: jest.fn(async (_hints: string | null): Promise<ReturnType<typeof heard> | null> => null),
  cancel: jest.fn(),
  modelState: jest.fn(withReady()),
  downloadModel: jest.fn(),
  setMobileDataDownloads: jest.fn(),
  deleteModel: jest.fn(async () => {}),
  transcribeFile: jest.fn(async () => ({ text: null, ms: 0, loadMs: 0, audioMs: 0 })),
  addListener: jest.fn((event: string, fn: Listener) => {
    (listeners[event] ??= new Set()).add(fn);
    return { remove: () => listeners[event]?.delete(fn) };
  }),
};

export { SIZES };
export const emit = (event: string, e: unknown) => listeners[event]?.forEach((fn) => fn(e));
