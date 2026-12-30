import { Children, isValidElement, type ReactNode } from "react";
import { Pressable, StyleSheet, View, type ViewStyle } from "react-native";
import { Text } from "@/ui/Text";
import { rangeColor } from "@harns/core/model/tones.js";
import { Icon, type IconName } from "./Icon";
import { Modal, stillTrack } from "./still";
import { useTheme } from "./theme";

/** How full something is (context, quota), coloured along the theme's range: 14×3 on cards, or any width. */
export function ContextBar({ used, width = 14, height = 3 }: { used: number; width?: number; height?: number }) {
  const t = useTheme();
  const share = Math.max(0, Math.min(1, used / 100));
  return (
    <View accessibilityLabel={`${Math.round(used)}% used`} style={[{ width, height, borderRadius: height, backgroundColor: t.c.tree, overflow: "hidden" }, stillTrack(t)]}>
      <View testID="context-fill" style={{ width: `${share * 100}%`, height: "100%", borderRadius: height, backgroundColor: rangeColor(t.c, share) }} />
    </View>
  );
}

/** A small rounded label with an optional icon (folder, branch, PR, Needs you). */
/** `shrink`: the chip gives up width when the row is full, its label cut short (a long folder name). */
export function Chip({ icon, label, tone = "muted", onPress, a11y, shrink }: { icon?: IconName; label: string; tone?: "muted" | "accent" | "needs"; onPress?: () => void; a11y?: string; shrink?: boolean }) {
  const t = useTheme();
  // E Ink: "Needs you" is white on black, as the tree's
  const inverted = t.eink && tone === "needs";
  const color = inverted ? t.c.background : tone === "needs" ? t.c.blocked : t.c.idle;
  return (
    <Pressable onPress={onPress} accessibilityRole={onPress ? "button" : "text"} accessibilityLabel={a11y ?? label}
      style={[styles.chip, shrink && styles.shrink, { borderColor: tone === "needs" ? t.c.blocked : t.c.border }, inverted && { backgroundColor: t.c.foreground }]}>
      {icon && <Icon name={icon} size={13} color={tone === "accent" ? t.c.accent : color} />}
      <Text numberOfLines={1} style={[styles.chipText, shrink && styles.shrink, { color, fontFamily: t.font.ui }]}>{label}</Text>
    </Pressable>
  );
}

/** A segmented toggle of icons (Chat / Terminal). */
export function Segmented<K extends string>({ items, value, onChange }: { items: { key: K; icon: IconName; label: string }[]; value: K; onChange: (k: K) => void }) {
  const t = useTheme();
  return (
    <View style={[styles.seg, { backgroundColor: t.c.surface, borderColor: t.c.border }]}>
      {items.map((it) => {
        const on = it.key === value;
        return (
          <Pressable key={it.key} onPress={() => onChange(it.key)} accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={it.label}
            style={[styles.segItem, on && { backgroundColor: t.eink ? t.c.foreground : t.c.selected }]}>
            <Icon name={it.icon} size={16} color={on ? (t.eink ? t.c.background : t.c.foreground) : t.c.idle} />
          </Pressable>
        );
      })}
    </View>
  );
}

/** An on/off switch in the theme's accent. */
export function Toggle({ value, onChange, label }: { value: boolean; onChange: (v: boolean) => void; label: string }) {
  const t = useTheme();
  return (
    <Pressable onPress={() => onChange(!value)} accessibilityRole="switch" accessibilityState={{ checked: value }} accessibilityLabel={label}
      style={[styles.toggle, { backgroundColor: value ? t.c.accent : t.c.border }, t.eink && { borderWidth: 2, padding: 1, borderColor: t.c.foreground, backgroundColor: value ? t.c.foreground : t.c.background }]}>
      <View style={[styles.knob, { backgroundColor: value ? t.c.onAccent : t.c.idle, transform: [{ translateX: value ? 16 : 0 }] }]} />
    </Pressable>
  );
}

/** A choice drawn as a picture (Settings' colours and fonts): outlined in the accent with a check when chosen. `a11y` names it where `label` alone repeats. */
export function PictureCard({ selected, label, a11y, onPress, children, style }: { selected: boolean; label: string; a11y?: string; onPress: () => void; children: ReactNode; style?: ViewStyle }) {
  const t = useTheme();
  return (
    <Pressable onPress={onPress} accessibilityRole="radio" accessibilityState={{ selected }} accessibilityLabel={a11y ?? label}
      style={[styles.card, { backgroundColor: t.c.surface, borderColor: selected ? t.c.accent : t.c.border }, style,
        t.eink && { borderColor: selected ? t.c.foreground : t.c.lineSoft, borderWidth: selected ? 3 : 1, padding: selected ? 4 : 6 }]}>
      {children}
      <Text style={[styles.cardLabel, { color: t.c.foreground, fontFamily: t.font.ui }]}>{label}</Text>
      {selected && (
        <View testID="picture-check" style={[styles.check, { backgroundColor: t.c.accent }]}>
          <Icon name="check" size={11} color={t.c.onAccent} />
        </View>
      )}
    </Pressable>
  );
}

/**
 * Settings' grouped rows, as Android's: one rounded card with a line between its children, under the group's title if it
 * has one. `label` names the card; `above` and `below` are drawn outside it (a warning, a footnote) and are dimmed with it.
 */
export function Group({ title, label, dim, first, above, below, children }: { title?: string; label?: string; dim?: boolean; first?: boolean; above?: ReactNode; below?: ReactNode; children: ReactNode }) {
  const t = useTheme();
  return (
    <View style={[styles.group, first && styles.groupFirst]}>
      {title ? <Text accessibilityRole="header" style={[styles.groupTitle, { color: t.c.foreground }]}>{title}</Text> : null}
      {dim && t.eink ? <Text style={[styles.off, { color: t.c.dim }]}>Unavailable for now</Text> : null}
      <View style={{ opacity: dim && !t.eink ? 0.4 : 1 }}>
        {above}
        <View accessibilityLabel={label} style={[styles.groupCard, { backgroundColor: t.c.surface, borderColor: t.c.border }]}>
          {Children.toArray(children).map((child, i) => (
            <View key={(isValidElement(child) && child.key) || i} style={i > 0 && { borderTopWidth: 1, borderTopColor: t.c.lineSoft }}>{child}</View>
          ))}
        </View>
        {below}
      </View>
    </View>
  );
}

/** A bottom sheet over a scrim; a press on the scrim closes it. */
export function Sheet({ open, onClose, children, label }: { open: boolean; onClose: () => void; children: ReactNode; label: string }) {
  const t = useTheme();
  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={[styles.scrim, t.eink && styles.clear]} onPress={onClose} accessibilityLabel="Close" />
      <View accessibilityLabel={label} style={[styles.sheet, { backgroundColor: t.c.raised, borderColor: t.c.border }, t.eink && { borderTopWidth: 2 }]}>
        <View style={[styles.handle, { backgroundColor: t.c.border }]} />
        {children}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  chip: { flexDirection: "row", alignItems: "center", gap: 5, height: 26, paddingHorizontal: 10, borderRadius: 13, borderWidth: 1, flexShrink: 0 },
  chipText: { fontSize: 12 },
  shrink: { flexShrink: 1, minWidth: 0 },
  seg: { flexDirection: "row", padding: 3, borderRadius: 10, borderWidth: 1 },
  segItem: { paddingVertical: 5, paddingHorizontal: 9, borderRadius: 7 },
  toggle: { width: 40, height: 24, borderRadius: 12, padding: 3 },
  knob: { width: 18, height: 18, borderRadius: 9 },
  card: { borderWidth: 1, borderRadius: 12, padding: 6 },
  cardLabel: { fontSize: 12, textAlign: "center", paddingTop: 6, paddingBottom: 2 },
  check: { position: "absolute", top: -6, right: -6, width: 18, height: 18, borderRadius: 9, alignItems: "center", justifyContent: "center" },
  group: { marginTop: 14 },
  groupFirst: { marginTop: 4 },
  groupTitle: { fontSize: 14, fontWeight: "500", marginBottom: 8, paddingHorizontal: 4 },
  groupCard: { borderWidth: 1, borderRadius: 14, overflow: "hidden" },
  scrim: { flex: 1, backgroundColor: "rgba(0,0,0,0.55)" },
  clear: { backgroundColor: "transparent" },
  off: { fontSize: 12, paddingHorizontal: 4, marginBottom: 6 },
  sheet: { borderTopLeftRadius: 22, borderTopRightRadius: 22, borderTopWidth: 1, paddingTop: 8, paddingBottom: 26 },
  handle: { width: 36, height: 4, borderRadius: 4, alignSelf: "center", marginBottom: 10 },
});
