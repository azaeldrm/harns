// Reanimated and Worklets have no native runtime in tests: use their official mocks.
jest.mock("react-native-reanimated", () => require("react-native-reanimated/mock"));

// MMKV is a Nitro native module: in tests it's an in-memory map with the same surface the app uses.
jest.mock("react-native-mmkv", () => ({
  createMMKV: () => {
    const values = new Map();
    return {
      getString: (k) => values.get(k),
      set: (k, v) => values.set(k, String(v)),
      remove: (k) => values.delete(k),
      clearAll: () => values.clear(),
    };
  },
}));
