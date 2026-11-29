import { render } from "@testing-library/react-native";
import { applyRead, blankSession, parseReader } from "@harns/core/model/chat/session.js";
import { keyRows } from "@harns/core/model/chat/transcript.js";
import { Row, linkedFiles } from "./rows";

const enc = encodeURIComponent;

describe("chat rows", () => {
  const session = () => {
    const s = blankSession();
    applyRead(s, parseReader([
      `PATH|${enc("/x.jsonl")}`,
      `S|${enc(JSON.stringify({ at: 1, p: 1 }))}`,
      `M|user|final|${enc("What does the elevation chart draw?")}`,
      `C|c1|${enc(JSON.stringify({ k: "shell", t: "Bash", d: "rg elevationChart" }))}`,
      `O|c1|${enc("web/main.js:12")}`,
      `M|assistant|final|${enc("It draws a sparkline in `web/main.js`. See [notes](<docs/elevation.md>).")}`,
      `S|${enc(JSON.stringify({ at: 18, id: "r1", out: 528 }))}`,
    ].join("\n") + "\n"));
    return keyRows(s.messages);
  };

  it("renders every row kind the session model makes", async () => {
    const rows = session();
    expect(rows.map((r: any) => r.kind)).toEqual(["message", "tools", "message", "stats"]);
    for (const r of rows) await render(<Row row={r} />);
  });
  it("the user's message shows as their bubble", async () => {
    const view = await render(<Row row={session()[0]} />);
    expect(view.getByText("What does the elevation chart draw?")).toBeTruthy();
  });
  it("a group of steps reads as one line", async () => {
    const view = await render(<Row row={session()[1]} />);
    expect(view.getByLabelText("Ran 1 command")).toBeTruthy();
  });
  it("the turn's numbers show under the reply", async () => {
    const view = await render(<Row row={session()[3]} />);
    expect(view.getByText(/528 tokens/)).toBeTruthy();
  });
  it("finds the files a reply names, for the chips", () => {
    expect(linkedFiles("Edited `web/main.js` and [the notes](<docs/elevation.md:12>), not `foo`.")).toEqual(["web/main.js", "docs/elevation.md"]);
  });
});
