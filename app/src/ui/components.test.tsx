import { render } from "@testing-library/react-native";
import { rangeColor } from "@harns/core/model/tones.js";
import { ContextBar, PictureCard } from "./components";
import { themeFor } from "./theme";
import { subLines } from "./TreeLines";
import { Text } from "react-native";

describe("components", () => {
  it.each([0, 50, 90])("ContextBar at %i%% takes its colour from the theme's range", async (used) => {
    const view = await render(<ContextBar used={used} />);
    const fill = view.getByTestId("context-fill");
    expect(fill.props.style.backgroundColor).toBe(rangeColor(themeFor("mono").c, used / 100));
  });
  it("PictureCard shows its check only when selected", async () => {
    const on = await render(<PictureCard selected label="Lively" onPress={() => {}}><Text>x</Text></PictureCard>);
    expect(on.queryByTestId("picture-check")).toBeTruthy();
    const off = await render(<PictureCard selected={false} label="harns" onPress={() => {}}><Text>x</Text></PictureCard>);
    expect(off.queryByTestId("picture-check")).toBeNull();
  });
  it("sub-agent lead marks ['│','└']: level 0 drops from the parent's icon (22), level 1 from a first sub-agent's icon centre (51)", () => {
    expect(subLines(["│", "└"])).toEqual([
      { x: 22, down: true, elbow: false, reach: 12 },
      { x: 51, down: false, elbow: true, reach: 12 },
    ]);
  });
  it("'├' draws both the vertical and the elbow; a blank level draws nothing", () => {
    expect(subLines(["├", ""]).map(({ x, down, elbow }) => ({ x, down, elbow }))).toEqual([{ x: 22, down: true, elbow: true }, { x: 51, down: false, elbow: false }]);
  });
  it("a first sub-agent's icon is centred on its parent's program logo (the title's start), deeper ones 23 px on", () => {
    const { subIconLeft, SUB_LINE } = require("./TreeLines");
    // the parent card: 8 px padding + 2 px border, a 24 px bar column, a 10 px gap → logo at 44, 14 px wide (centre 51)
    expect(subIconLeft(1) + SUB_LINE.iconSize / 2).toBe(44 + 14 / 2);
    expect(subIconLeft(2) - subIconLeft(1)).toBe(23);
    // the row's own elbow is the desktop's, scaled: 12 px into the row, short of its icon, never closer than 2 px
    const own = subLines(["└"])[0];
    expect(own.reach).toBe(12);
    expect(own.x + own.reach).toBeLessThan(subIconLeft(1) - 2);
    const deep = subLines(["│", "└"])[1];
    expect(deep.x + deep.reach).toBeLessThanOrEqual(subIconLeft(2) - 2);
  });
});
