import { fireEvent, render } from "@testing-library/react-native";
import { themeFor } from "../theme";
import { Row } from "./rows";
import { drawDiagram } from "./Diagram";

const reply = (text: string) => ({ kind: "message", role: "assistant", key: text, text });

describe("mermaid diagrams, drawn by Pele as on the desktop", () => {
  it("Pele draws a flowchart, the theme's colours baked in (no CSS variables left for react-native-svg)", () => {
    const t = themeFor("mono");
    const d = drawDiagram("flowchart LR\n  A[Phone] --> B{hc}", t) as any;
    expect(d.error).toBeUndefined();
    expect(d.svg.startsWith("<svg")).toBe(true);
    expect(d.svg).not.toContain("var(");
    expect(d.svg).toContain(t.c.foreground.slice(0, 7));
    expect(d.width).toBeGreaterThan(0);
    // the root's CSS shorthands become attributes react-native-svg reads
    const root = d.svg.slice(0, d.svg.indexOf(">"));
    expect(root).not.toContain("style=");
    expect(root).toContain('font-size="16"');
    expect(root).toContain(`font-family="${t.font.ui}"`);
  });

  it("every diagram type the desktop draws is registered", () => {
    const t = themeFor("mono");
    for (const src of ["sequenceDiagram\n  A->>B: hi", "pie title P\n  \"a\" : 1", "stateDiagram-v2\n  [*] --> On", "gantt\n  title G\n  section S\n  Task :a1, 2026-01-01, 3d",
      "classDiagram\n  A <|-- B", "erDiagram\n  A ||--o{ B : has", "mindmap\n  root\n    a", "timeline\n  2026 : harns", "gitGraph\n  commit"]) {
      expect((drawDiagram(src, t) as any).error).toBeUndefined();
    }
  });

  it("a reply's ```mermaid block is a diagram, not code; a tap opens it larger", async () => {
    const v = await render(<Row row={reply("Here:\n\n```mermaid\nflowchart TD\n  A --> B\n```\n\nDone.")} />);
    expect(v.getByTestId("diagram")).toBeTruthy();
    expect(v.queryByText(/flowchart TD/)).toBeNull();
    expect(v.queryByLabelText("Close the diagram")).toBeNull();
    await fireEvent.press(v.getByTestId("diagram"));
    expect(v.getByLabelText("Close the diagram")).toBeTruthy();
  });

  it("one Pele can't read shows its source and why", async () => {
    const v = await render(<Row row={reply("```mermaid\nflowchart TD\n  A -->\n```")} />);
    expect(v.getByTestId("diagram-failed")).toBeTruthy();
    expect(v.getByText(/Couldn't draw this diagram: /)).toBeTruthy();
    expect(v.getByText(/flowchart TD/)).toBeTruthy();
  });

  it("other fences stay code", async () => {
    const v = await render(<Row row={reply("```js\nconst a = 1;\n```")} />);
    expect(v.queryByTestId("diagram")).toBeNull();
    expect(v.getByText(/const a = 1;/)).toBeTruthy();
  });
});
