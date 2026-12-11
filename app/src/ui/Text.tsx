import type { ComponentProps } from "react";
import { StyleSheet, Text as RNText, TextInput as RNTextInput, type StyleProp, type TextStyle } from "react-native";
import { levelOf, useTheme, type Theme } from "./theme";

/**
 * `style` in the theme's font (the App font, or the Chat font inside InChatFont): text with no font, or one of that font's own names, gets the
 * face for its weight (fontWeight 500 → medium, 600 → semibold). Text in another font (monospace code) is left alone.
 */
export function inUiFont(font: Theme["font"], style: StyleProp<TextStyle>): StyleProp<TextStyle> {
  const flat = StyleSheet.flatten(style) ?? {};
  const fam = flat.fontFamily;
  if (fam !== undefined && fam !== font.ui && fam !== font.uiMedium && fam !== font.uiSemibold) return style;
  const level = levelOf(flat.fontWeight) ?? (fam === undefined || fam === font.ui ? "regular" : fam === font.uiSemibold ? "semibold" : "medium");
  return [style, font.faces[level]];
}

/** react-native's Text in the theme's font. Every screen uses this one, so the font settings reach all text. */
export function Text({ style, ...rest }: ComponentProps<typeof RNText>) {
  const t = useTheme();
  return <RNText {...rest} style={inUiFont(t.font, style)} />;
}

/** react-native's TextInput in the theme's font. Under E Ink its cursor and selection are the text's black and a gray. */
export function TextInput({ style, ...rest }: ComponentProps<typeof RNTextInput>) {
  const t = useTheme();
  // without these Android draws them in its own accent, a teal
  const ink = t.eink ? { cursorColor: t.c.foreground, selectionHandleColor: t.c.foreground, selectionColor: "#aaaaaa" } : undefined;
  return <RNTextInput {...rest} {...ink} style={inUiFont(t.font, style)} />;
}
