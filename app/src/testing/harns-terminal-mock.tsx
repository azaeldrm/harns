import { forwardRef } from "react";
import { View } from "react-native";

/** harns-terminal in unit tests: a plain view. */
export const HarnsTerminalView = forwardRef<unknown, any>(function HarnsTerminalView(props, _ref) {
  return <View accessibilityLabel={props.accessibilityLabel} />;
});
