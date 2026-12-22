/**
 * What the E Ink theme makes still, in one place: the mark that stands for a spinner, modals and screens that appear
 * without sliding, scrolling without the overshoot or the bars, and the flat looks that replace shadows and light fills.
 * Under any other theme each of these is React Native's own.
 */
import { router } from "expo-router";
import type { ComponentProps, ReactNode } from "react";
import { ActivityIndicator, Modal as RNModal, Pressable, ScrollView as RNScrollView, StyleSheet, View, type ModalProps } from "react-native";
import Svg, { Circle } from "react-native-svg";
import { SwipeToClose } from "harns-keys";
import { Icon } from "./Icon";
import { useTopInset } from "./insets";
import { useTheme, type Theme } from "./theme";

/** E Ink's "something is under way": a ring with a dot in it, which a frozen spinner's arc would not say. */
export function StillMark({ size = 15, color, label = "working" }: { size?: number; color?: string; label?: string }) {
  const t = useTheme();
  const c = color ?? t.c.foreground;
  return (
    <Svg width={size} height={size} viewBox="0 0 16 16" accessibilityLabel={label}>
      <Circle cx="8" cy="8" r="6.5" stroke={c} strokeWidth="1.5" fill="none" />
      <Circle cx="8" cy="8" r="3" fill={c} />
    </Svg>
  );
}

/** Android's spinning wheel, or E Ink's still mark. */
export function Busy({ color, size }: { color: string; size?: "small" }) {
  const t = useTheme();
  return t.eink ? <StillMark size={16} color={color} label="busy" /> : <ActivityIndicator size={size} color={color} />;
}

/** A modal that a touchpad's swipe closes too, and that under E Ink appears and goes at once. */
export function Modal({ animationType, children, ...props }: ModalProps) {
  const t = useTheme();
  return <RNModal {...props} animationType={t.eink ? "none" : animationType}><SwipeToClose style={styles.page}>{children}</SwipeToClose></RNModal>;
}

const STILL_SCROLL = { overScrollMode: "never", showsVerticalScrollIndicator: false, showsHorizontalScrollIndicator: false } as const;
/** E Ink's scroll props (no stretch past the ends, no fading bars), for a list; nothing under another theme. */
export const useStillScroll = () => (useTheme().eink ? STILL_SCROLL : undefined);

/** A ScrollView with E Ink's scroll props. */
export function ScrollView(props: ComponentProps<typeof RNScrollView>) {
  const still = useStillScroll();
  return <RNScrollView {...props} {...still} />;
}

/** No shadow: E Ink draws a border instead. */
export const FLAT = { elevation: 0 } as const;

/** A bar's track under E Ink: white inside a black line, so the black fill reads. */
export const stillTrack = (t: Theme) => (t.eink ? { backgroundColor: t.c.background, borderWidth: 1, borderColor: t.c.border, borderRadius: 3, height: 6 } : undefined);

/** The root stack's options: under E Ink, one screen replaces another without a transition. */
export const stackOptions = (eink: boolean, background: string) => ({
  headerShown: false,
  ...(eink ? { animation: "none" as const } : {}),
  contentStyle: { backgroundColor: background },
});

/**
 * A sheet's options. react-native-screens always slides a form sheet (`animation: "none"` doesn't stop it), so under
 * E Ink it's a plain modal page instead, with SheetFrame's close button.
 */
export const sheetOptions = <T extends object>(eink: boolean, sheet: T) =>
  eink ? { presentation: "modal" as const, animation: "none" as const } : { presentation: "formSheet" as const, ...sheet };

/** A sheet route's content: as it is, or under E Ink a page with a close button (a plain page can't be dragged away). */
export function SheetFrame({ children }: { children: ReactNode }) {
  const t = useTheme();
  const top = useTopInset();
  if (!t.eink) return children;
  return (
    <View style={[styles.page, { backgroundColor: t.c.raised, paddingTop: top }]}>
      <View style={[styles.bar, { borderBottomColor: t.c.border }]}>
        <Pressable onPress={() => router.back()} accessibilityRole="button" accessibilityLabel="Close" style={styles.close}><Icon name="x" size={22} /></Pressable>
      </View>
      <View style={styles.page}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1 },
  bar: { height: 48, flexDirection: "row", justifyContent: "flex-end", alignItems: "center", paddingHorizontal: 8, borderBottomWidth: 1 },
  close: { width: 48, height: 48, alignItems: "center", justifyContent: "center" },
});
