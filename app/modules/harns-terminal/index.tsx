import { requireNativeView } from "expo";
import { forwardRef, useImperativeHandle, useRef, type ComponentType } from "react";
import type { ViewProps } from "react-native";

export type TerminalTheme = { foreground: string; background: string; cursor: string; ansi: string[] };
export type HarnsTerminalHandle = { feed(base64: string): Promise<void>; reset(): Promise<void>; showKeyboard(): Promise<void> };
type NativeProps = ViewProps & {
  theme: TerminalTheme;
  /** Black text on white whatever the program writes, inverse as white on black (E Ink screens). Default false. */
  monochrome?: boolean;
  /** The text's size in sp (scaled pixels), and the range a pinch moves it in. */
  fontSize?: number;
  minFontSize: number;
  maxFontSize: number;
  fontFamily?: string;
  onInput?: (e: { nativeEvent: { data: string } }) => void;
  onResize?: (e: { nativeEvent: { cols: number; rows: number } }) => void;
  /** A pinch changed the text's size: the new one, in sp. */
  onFontSize?: (e: { nativeEvent: { size: number } }) => void;
};

const Native = requireNativeView("HarnsTerminal") as ComponentType<NativeProps & { ref?: unknown }>;

/** Termux's native terminal view showing a remote terminal: feed() it hc's attach bytes (Base64). */
export const HarnsTerminalView = forwardRef<HarnsTerminalHandle, NativeProps>(function HarnsTerminalView(props, ref) {
  const native = useRef<any>(null);
  useImperativeHandle(ref, () => ({
    feed: (b64) => native.current?.feed(b64),
    reset: () => native.current?.reset(),
    showKeyboard: () => native.current?.showKeyboard(),
  }));
  return <Native ref={native} {...props} />;
});
