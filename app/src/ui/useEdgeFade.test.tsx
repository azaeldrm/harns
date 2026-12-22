import { fireEvent, render } from "@testing-library/react-native";
import { Text } from "react-native";
import { ThemeProvider } from "@/ui/theme";
import { TreeScrollView } from "@/ui/tree/TreeScrollView";
import { edgesFor } from "./useEdgeFade";

describe("a list's faded edges", () => {
  it.each([
    ["at the top", 0, { start: 0, end: 32 }],
    ["just scrolled, it grows in", 6, { start: 8, end: 32 }],
    ["in the middle", 200, { start: 32, end: 32 }],
    ["near the end", 595, { start: 32, end: 8 }],
    ["at the end", 600, { start: 32, end: 0 }],
    ["stretched past the end", 640, { start: 32, end: 0 }],
  ])("%s", (_name, y, edges) => { expect(edgesFor(y, 1000, 400)).toEqual(edges); });
  it("none when everything fits", () => { expect(edgesFor(0, 300, 400)).toEqual({ start: 0, end: 0 }); });

  const scrolled = async (name: "eink" | "mono", fade: boolean) => {
    const v = await render(<ThemeProvider name={name}><TreeScrollView fade={fade} accessibilityLabel="list"><Text>row</Text></TreeScrollView></ThemeProvider>);
    const list = () => v.getByLabelText("list");
    await fireEvent(list(), "layout", { nativeEvent: { layout: { height: 400 } } });
    await fireEvent(list(), "contentSizeChange", 300, 1000);
    await fireEvent.scroll(list(), { nativeEvent: { contentOffset: { y: 200 } } });
    return list().props.fadingEdgeLength;
  };
  it("the machines' list says which edges fade", async () => { expect(await scrolled("mono", true)).toEqual({ start: 32, end: 32 }); });
  it("not in the phone's list, nor under E Ink", async () => {
    expect(await scrolled("mono", false)).toBeUndefined();
    expect(await scrolled("eink", true)).toBeUndefined();
  });
});
