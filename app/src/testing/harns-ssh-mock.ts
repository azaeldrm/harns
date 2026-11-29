/** harns-ssh in unit tests: no native module; tests that need behaviour replace these with jest.fn(). */
export const HarnsSsh = {
  isTailscaleUp: jest.fn(() => true),
  ensureKey: jest.fn(async () => ({ publicKey: "ssh-ed25519 AAAATEST harns-test" })),
  probeHostKey: jest.fn(async () => ({ alg: "ssh-ed25519", key: "AAAA", sha256: "SHA256:test" })),
  bootstrap: jest.fn(async () => {}),
  openLink: jest.fn(async () => {}),
  write: jest.fn(),
  close: jest.fn(async () => {}),
  debugScanDataDir: jest.fn(async () => 0),
  addListener: jest.fn(() => ({ remove: jest.fn() })),
};
