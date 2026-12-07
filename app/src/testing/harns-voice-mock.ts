/**
 * harns-voice in unit tests: Hex answers and says nothing unless a test says so; the on-phone model isn't downloaded,
 * recording starts, and stop hears nothing. `emit` plays an event (onLevel, onDownload) to the listeners.
 */
type Listener = (e: any) => void;
const listeners: Record<string, Set<Listener>> = {};

/** As the native ModelState says it before the download: ModelPin.turbo, Whisper large-v3-turbo Q8_0. */
export const absentModel = { status: "absent", percent: 0, problem: null, bytes: 0, size: 886_381_728 };

export const HarnsVoice = {
  answerer: jest.fn(() => "hex"),
  listen: jest.fn(async () => null),
  start: jest.fn(async () => {}),
  stop: jest.fn(async (_hints: string | null): Promise<string | null> => null),
  cancel: jest.fn(),
  modelState: jest.fn(() => ({ ...absentModel })),
  downloadModel: jest.fn(),
  deleteModel: jest.fn(async () => {}),
  transcribeFile: jest.fn(async () => ({ text: null, ms: 0, loadMs: 0, audioMs: 0 })),
  addListener: jest.fn((event: string, fn: Listener) => {
    (listeners[event] ??= new Set()).add(fn);
    return { remove: () => listeners[event]?.delete(fn) };
  }),
};

export const emit = (event: string, e: unknown) => listeners[event]?.forEach((fn) => fn(e));
