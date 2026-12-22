import { View } from "react-native";

/** harns-keys in unit tests: no hardware keyboard unless a test says so. */
export const HarnsKeys = {
  start: jest.fn(),
  take: jest.fn(),
  hasKeyboard: jest.fn(() => false),
  back: jest.fn(),
  addListener: jest.fn(() => ({ remove: jest.fn() })),
};
export const SwipeToClose = View;
