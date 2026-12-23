/** harns-bridge in unit tests: Hoxus isn't installed unless a test says so. */
export const HarnsBridge = {
  listen: jest.fn(),
  respond: jest.fn(),
  hold: jest.fn(),
  listenForDumps: jest.fn(),
  respondToDump: jest.fn(),
  access: jest.fn(() => ({ installed: null as string | null, pinned: null as string | null })),
  allow: jest.fn(() => ({ installed: null as string | null, pinned: null as string | null })),
  revoke: jest.fn(() => ({ installed: null as string | null, pinned: null as string | null })),
  addListener: jest.fn(() => ({ remove: jest.fn() })),
};
