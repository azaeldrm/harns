/**
 * harns-voice in unit tests: Hex answers and says nothing unless a test says so; no on-phone model is downloaded,
 * recording starts, and stop hears nothing. `emit` plays an event (onLevel, onDownload) to the listeners.
 */
type Listener = (e: any) => void;
const listeners: Record<string, Set<Listener>> = {};

type Model = "whisper" | "nano";
const SIZES = { whisper: 886_381_728, nano: 527_797_280 }; // ModelPin's
/** A model's state as the native module says it: not downloaded, unless `o` says otherwise. */
export const modelOf = (model: Model, o: object = {}) => ({ model, status: "absent", percent: 0, problem: null, bytes: 0, size: SIZES[model], ...o });
/** The same, on the phone. */
export const readyModel = (model: Model) => modelOf(model, { status: "ready", percent: 100, bytes: SIZES[model] });
/** modelState with these models on the phone and no other. */
export const withReady = (...on: Model[]) => (model: Model) => (on.includes(model) ? readyModel(model) : modelOf(model));
/** What stop() resolves with for `text`. */
export const heard = (text: string, model: Model = "whisper") => ({ text, model, audioMs: 11_000, ms: 1_020, waitMs: 0 });

export const HarnsVoice = {
  answerer: jest.fn(() => "hex"),
  listen: jest.fn(async () => null),
  start: jest.fn(async (_model: Model) => {}),
  stop: jest.fn(async (_hints: string | null): Promise<ReturnType<typeof heard> | null> => null),
  cancel: jest.fn(),
  modelState: jest.fn((model: Model) => modelOf(model)),
  downloadModel: jest.fn(),
  deleteModel: jest.fn(async () => {}),
  transcribeFile: jest.fn(async () => ({ text: null, ms: 0, loadMs: 0, audioMs: 0 })),
  addListener: jest.fn((event: string, fn: Listener) => {
    (listeners[event] ??= new Set()).add(fn);
    return { remove: () => listeners[event]?.delete(fn) };
  }),
};

export const emit = (event: string, e: unknown) => listeners[event]?.forEach((fn) => fn(e));
