import { View } from "react-native";
import { useTheme } from "./theme";

/**
 * harns's tree lines (machine-sidebar's treeLines), scaled for touch: a 1 px vertical at `x` running down the row when
 * `down`, and an elbow when `elbow`: a box `reach` wide and `elbowAt` tall, clipped to the rounded bottom-left corner
 * of a box twice as wide, so the line curves into the row at `elbowAt`.
 */
export function TreeLine({ x, elbowAt, down, elbow, reach }: { x: number; elbowAt: number; down: boolean; elbow: boolean; reach: number }) {
  const t = useTheme();
  return (
    <>
      {down && <View testID="tree-v" style={{ position: "absolute", left: x, top: 0, bottom: 0, width: 1, backgroundColor: t.c.tree }} />}
      {elbow && (
        <View testID="tree-elbow" style={{ position: "absolute", left: x, top: 0, width: reach, height: elbowAt, overflow: "hidden" }}>
          <View style={{ position: "absolute", left: 0, bottom: 0, width: 2 * reach, height: Math.max(elbowAt, 2 * reach),
            borderLeftWidth: 1, borderBottomWidth: 1, borderColor: t.c.tree, borderBottomLeftRadius: reach }} />
        </View>
      )}
    </>
  );
}

/** How a tree mark (│ ├ └ or blank: core/model/agents.js) is drawn: a line on down, and/or an elbow into the row. */
export const markLine = (m: string) => ({ down: m === "│" || m === "├", elbow: m === "├" || m === "└" });

/** Machine level: the line from under the machine's disc at x 32, elbows reaching 14 px. */
export const MACHINE_LINE = { x: 32, reach: 14 };
/**
 * Sub-agent levels. A level-n row's icon (18 px) starts at 19 + 23·n from the card's left, so a first sub-agent's icon
 * is centred on its parent's second line's program logo (where the title starts) and each level steps 23 px. The
 * level-0 line drops from the parent agent's icon (x 22); a deeper level's from its parent sub-agent's icon centre.
 * The row's own elbow is the desktop's (machine-sidebar's subRow: 9 px into a 26 px row), scaled to the 34 px row: it
 * drops, curves 12 px into the row at 17, and stops short of the icon (never closer than 2 px).
 */
export const SUB_LINE = { x0: 22, step: 23, icon: 19, iconSize: 18, row: 34, reach: 12 };
export const subLineX = (j: number) => (j === 0 ? SUB_LINE.x0 : SUB_LINE.icon + SUB_LINE.iconSize / 2 + SUB_LINE.step * j);
export const subIconLeft = (n: number) => SUB_LINE.icon + SUB_LINE.step * n;

/** The lines a sub-agent row draws for its lead marks (│ ├ └ or blank per level), as subRow does. */
export function subLines(marks: string[]): { x: number; down: boolean; elbow: boolean; reach: number }[] {
  const n = marks.length;
  return marks.map((m, j) => ({ x: subLineX(j), ...markLine(m), reach: Math.min(SUB_LINE.reach, subIconLeft(n) - 2 - subLineX(j)) }));
}

export function SubTreeLines({ marks }: { marks: string[] }) {
  return (
    <>
      {subLines(marks).map((l, j) => (
        <TreeLine key={j} x={l.x} elbowAt={SUB_LINE.row / 2} down={l.down} elbow={l.elbow} reach={l.reach} />
      ))}
    </>
  );
}
