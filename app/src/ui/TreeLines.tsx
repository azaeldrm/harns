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
/** Sub-agent levels: lines at 22 + 23·j from the card's left, elbows reaching 12 px, rows 34 px (elbow at 17). */
export const SUB_LINE = { x0: 22, step: 23, reach: 12, row: 34 };

/** The lines a sub-agent row draws for its lead marks (│ ├ └ or blank per level), as subRow does. */
export function subLines(marks: string[]): { x: number; down: boolean; elbow: boolean }[] {
  return marks.map((m, j) => ({ x: SUB_LINE.x0 + SUB_LINE.step * j, ...markLine(m) }));
}

export function SubTreeLines({ marks }: { marks: string[] }) {
  return (
    <>
      {subLines(marks).map((l, j) => (
        <TreeLine key={j} x={l.x} elbowAt={SUB_LINE.row / 2} down={l.down} elbow={l.elbow} reach={SUB_LINE.reach} />
      ))}
    </>
  );
}
