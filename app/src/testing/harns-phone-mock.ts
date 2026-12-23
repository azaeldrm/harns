/** harns-phone in unit tests: a build without the phone's tools; a test that needs them replaces these. */
export const HarnsPhone = {
  hasToolset: jest.fn(() => false),
  status: jest.fn((_: string[]) => ({ unpacked: false, commands: [] as string[] })),
  openLink: jest.fn(async () => {}),
  write: jest.fn(),
  close: jest.fn(async () => {}),
  addListener: jest.fn(() => ({ remove: jest.fn() })),
};
