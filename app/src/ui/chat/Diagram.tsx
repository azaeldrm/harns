import { useMemo, useState } from "react";
import { Pressable, StyleSheet, View, useWindowDimensions } from "react-native";
import { Modal, ScrollView } from "../still";
import { SvgXml } from "react-native-svg";
import { register, render } from "pele/core";
import flowchart from "pele/diagrams/flowchart";
import sequence from "pele/diagrams/sequence";
import state from "pele/diagrams/state";
import klass from "pele/diagrams/class";
import er from "pele/diagrams/er";
import gantt from "pele/diagrams/gantt";
import pie from "pele/diagrams/pie";
import mindmap from "pele/diagrams/mindmap";
import timeline from "pele/diagrams/timeline";
import gitGraph from "pele/diagrams/gitGraph";
import { bake, DIAGRAM_MONO } from "@harns/core/model/diagram-bake.js";
import { Text } from "@/ui/Text";
import { Icon } from "../Icon";
import { useTheme, type Theme } from "../theme";

// the desktop's set (harns-layout's vendored Pele): same version, same diagram types
register(flowchart, sequence, state, klass, er, gantt, pie, mindmap, timeline, gitGraph);

export type Drawn = { svg: string; width: number; height: number } | { error: string };

const KEPT = 100;
const drawn = new Map<string, Drawn>();

/** Pele's variables from the theme, as the desktop fills them (harns-layout's diagrams.js colorsOf). */
const colorsOf = (t: Theme) => {
  const c = (v: string) => String(v ?? "").slice(0, 7);
  return { bg: c(t.c.background), fg: c(t.c.foreground), muted: c(t.c.muted), line: c(t.c.muted), surface: c(t.c.surface),
    "surface-alt": c(t.c.raised), border: c(t.c.border), accent: c(t.c.accent), font: t.font.ui, "font-mono": DIAGRAM_MONO };
};

/**
 * Pele's root `style` (CSS shorthands such as `font:16px sans-serif` and `height:auto`, which react-native-svg doesn't
 * read) as the plain attributes it means: the font's size and family, and the text colour.
 */
export const forPhone = (svg: string) => svg.replace(/^<svg([^>]*?) style="([^"]*)"/, (_all, attrs: string, style: string) => {
  const family = /font-family:([^;]*)/.exec(style)?.[1], color = /(?:^|;)color:([^;]*)/.exec(style)?.[1];
  return `<svg${attrs} font-size="16"${family ? ` font-family="${family.replace(/"/g, "'")}"` : ""}${color ? ` color="${color}"` : ""}`;
});

const THEME_COLORS = new WeakMap<Theme, { colors: ReturnType<typeof colorsOf>; key: string }>();

function themeColors(t: Theme) {
  let cached = THEME_COLORS.get(t);
  if (!cached) {
    const colors = colorsOf(t);
    cached = { colors, key: JSON.stringify(colors) };
    THEME_COLORS.set(t, cached);
  }
  return cached;
}

/** A mermaid source drawn by Pele in this theme, its colours baked in; kept, so a chat re-rendering doesn't redraw. */
export function drawDiagram(source: string, t: Theme): Drawn {
  const { colors, key: themeKey } = themeColors(t);
  const key = `${source}\u0000${themeKey}`;
  let d = drawn.get(key);
  if (!d) {
    try {
      const r = render(source, { fontFamily: "Geist" });
      d = { svg: forPhone(bake(r.svg, colors)), width: r.width, height: r.height };
    } catch (e) {
      d = { error: String((e as Error)?.message ?? e).split("\n")[0] };
    }
    drawn.set(key, d);
    while (drawn.size > KEPT) drawn.delete(drawn.keys().next().value!);
  }
  return d;
}

/**
 * A ```mermaid block from a reply or a markdown file, drawn by Pele as the desktop draws it: fitted to the column, a tap
 * opens it at full size to pan; one Pele can't read shows its source and why.
 */
export function Diagram({ source, codeStyle }: { source: string; codeStyle?: object }) {
  const t = useTheme();
  const d = useMemo(() => drawDiagram(source, t), [source, t]);
  const [width, setWidth] = useState(0);
  const [open, setOpen] = useState(false);
  const screen = useWindowDimensions();
  if ("error" in d) {
    return (
      <View testID="diagram-failed" style={styles.failed}>
        <Text selectable style={codeStyle}>{source}</Text>
        <Text style={{ color: t.c.dim, fontSize: 12 }}>{`Couldn't draw this diagram: ${d.error}`}</Text>
      </View>
    );
  }
  const w = Math.min(d.width, width || d.width), h = (d.height * w) / d.width;
  return (
    <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={styles.wrap}>
      <Pressable onPress={() => setOpen(true)} accessibilityRole="imagebutton" accessibilityLabel="Diagram, tap to open it larger" testID="diagram">
        {width > 0 ? <SvgXml xml={d.svg} width={w} height={h} /> : <View style={{ height: h }} />}
      </Pressable>
      {open && (
        <Modal visible transparent animationType="fade" onRequestClose={() => setOpen(false)}>
          <View style={[styles.full, { backgroundColor: t.c.background }]}>
            <Pressable onPress={() => setOpen(false)} accessibilityLabel="Close the diagram" hitSlop={12} style={styles.close}><Icon name="x" size={22} /></Pressable>
            <ScrollView contentContainerStyle={styles.center}>
              <ScrollView horizontal contentContainerStyle={styles.center}>
                {/* at least the screen's width, so a small diagram opens larger than in the chat */}
                <SvgXml xml={d.svg} width={Math.max(d.width, screen.width - 32)} height={(d.height * Math.max(d.width, screen.width - 32)) / d.width} />
              </ScrollView>
            </ScrollView>
          </View>
        </Modal>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginVertical: 8 },
  failed: { gap: 6, marginVertical: 8 },
  full: { flex: 1, paddingTop: 56 },
  close: { position: "absolute", top: 16, right: 16, zIndex: 1 },
  center: { flexGrow: 1, alignItems: "center", justifyContent: "center", padding: 16 },
});
