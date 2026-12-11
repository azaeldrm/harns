import { forwardRef, useImperativeHandle } from "react";
import { View } from "react-native";

/** harns-terminal in unit tests: a plain view, with the native view's handle (feed, reset, showKeyboard) as jest.fn()s. */
export const HarnsTerminalView = forwardRef<unknown, any>(function HarnsTerminalView(props, ref) {
  useImperativeHandle(ref, () => ({ feed: jest.fn(async () => {}), reset: jest.fn(async () => {}), showKeyboard: jest.fn(async () => {}) }));
  return <View {...props} />; // its props stay readable, and its events can be fired
});
