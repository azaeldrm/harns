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
  it("sub-agent lead marks ['│','└'] draw a vertical at 22 and an elbow at 45", () => {
    expect(subLines(["│", "└"])).toEqual([
      { x: 22, down: true, elbow: false },
      { x: 45, down: false, elbow: true },
    ]);
  });
  it("'├' draws both the vertical and the elbow; a blank level draws nothing", () => {
    expect(subLines(["├", ""])).toEqual([{ x: 22, down: true, elbow: true }, { x: 45, down: false, elbow: false }]);
  });
});
