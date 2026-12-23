import type { PhoneDeviceInfo } from "harns-phone";

const DEFAULT_INFO: PhoneDeviceInfo = {
  manufacturer: "",
  model: "",
  androidVersion: "",
  sdkInt: 0,
  cpuModel: "",
  cpuCores: 0,
  cpuLoad: null,
  cpuPercent: null,
  memoryTotal: null,
  memoryAvailable: null,
  storageTotal: null,
  storageAvailable: null,
  batteryLevel: null,
  batteryCharging: null,
  uptimeSec: 0,
  toolsVersion: null,
  piVersion: null,
};

/** harns-phone in unit tests: a build without the phone's tools; a test that needs them replaces these. */
export const HarnsPhone = {
  hasToolset: jest.fn(() => false),
  status: jest.fn((_: string[]) => ({ unpacked: false, commands: [] as string[] })),
  deviceInfo: jest.fn(async (): Promise<PhoneDeviceInfo> => ({ ...DEFAULT_INFO })),
  openLink: jest.fn(async () => {}),
  write: jest.fn(),
  close: jest.fn(async () => {}),
  addListener: jest.fn(() => ({ remove: jest.fn() })),
};
