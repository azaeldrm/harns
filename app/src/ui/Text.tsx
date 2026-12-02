import type { ComponentProps } from "react";
import { StyleSheet, Text as RNText, TextInput as RNTextInput, type StyleProp, type TextStyle } from "react-native";
import { levelOf, useTheme, type Theme } from "./theme";

/**
 * `style` in the interface font (Settings): text with no font, or one of the interface font's own names, gets the
 * face for its weight (fontWeight 500 → medium, 600 → semibold). Text in another font (monospace code) is left alone.
 */
export function inUiFont(font: Theme["font"], style: StyleProp<TextStyle>): StyleProp<TextStyle> {
  const flat = StyleSheet.flatten(style) ?? {};
  const fam = flat.fontFamily;
  if (fam !== undefined && fam !== font.ui && fam !== font.uiMedium && fam !== font.uiSemibold) return style;
  const level = levelOf(flat.fontWeight) ?? (fam === undefined || fam === font.ui ? "regular" : fam === font.uiSemibold ? "semibold" : "medium");
  return [style, font.faces[level]];
}

/** react-native's Text in the interface font. Every screen uses this one, so the Interface font setting reaches all text. */
export function Text({ style, ...rest }: ComponentProps<typeof RNText>) {
  const t = useTheme();
  return <RNText {...rest} style={inUiFont(t.font, style)} />;
}

/** react-native's TextInput in the interface font. */
export function TextInput({ style, ...rest }: ComponentProps<typeof RNTextInput>) {
  const t = useTheme();
  return <RNTextInput {...rest} style={inUiFont(t.font, style)} />;
}
