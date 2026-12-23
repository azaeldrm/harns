// Reanimated and Worklets have no native runtime in tests: use their official mocks.
jest.mock("react-native-reanimated", () => require("react-native-reanimated/mock"));

// MMKV is a Nitro native module: in tests it's an in-memory map with the same surface the app uses.
jest.mock("react-native-mmkv", () => ({
  existsMMKV: () => false,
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

// Skia draws through a native module: in tests its components render nothing and its helpers are inert.
jest.mock("@shopify/react-native-skia", () => {
  const React = require("react");
  const { View } = require("react-native");
  return {
    Canvas: ({ children, ...props }) => React.createElement(View, props, children),
    Picture: () => null,
    Skia: { Paint: () => ({ setAntiAlias() {}, setColor() {}, setStrokeWidth() {} }), Color: (c) => c },
    createPicture: () => null,
    useClock: () => ({ value: 0 }),
  };
});

/** react-native-gesture-handler 3 needs the UI runtime, which Jest lacks: a detector renders its child, holding the
 * gesture as `__pan` for tests to drive, and a gesture is its config. A test can still mock it its own way. */
jest.mock("react-native-gesture-handler", () => {
  const React = require("react");
  const { View } = require("react-native");
  return {
    GestureDetector: ({ gesture, children }) => React.cloneElement(children, { __pan: gesture }),
    GestureHandlerRootView: View,
    usePanGesture: (config) => config,
  };
});

// React Native's own test window (750 x 1334) is a tablet's: tests run in a phone's unless they set another.
const { Dimensions } = require("react-native");
const phone = { width: 412, height: 915, scale: 2, fontScale: 1 };
Dimensions.set({ window: phone, screen: phone });
