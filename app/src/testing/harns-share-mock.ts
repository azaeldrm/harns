/** harns-share in unit tests: no share waiting unless a test says so. */
export const HarnsShare = {
  take: jest.fn(async () => null),
  addListener: jest.fn(() => ({ remove: jest.fn() })),
};
