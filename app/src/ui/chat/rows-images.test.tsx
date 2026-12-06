import { fireEvent, render } from "@testing-library/react-native";
import { ChatMachine, Row, openLink } from "./rows";

const mockPreview = jest.fn();
jest.mock("@/services/sent-images", () => ({ useSentImage: (m: string, p: string) => mockPreview(m, p) }));

describe("the person's message", () => {
  it("shows its images above the bubble, fetched from the session's machine", async () => {
    mockPreview.mockReturnValue("file:///cache/sent/m~t1~a.jpg");
    const v = await render(<ChatMachine.Provider value="m"><Row row={{ kind: "message", role: "user", text: "see", images: ["/f/t1/a.jpg"], key: "k" }} /></ChatMachine.Provider>);
    expect(v.getByLabelText("image a.jpg")).toBeTruthy();
    expect(v.getByText("see")).toBeTruthy();
    expect(mockPreview).toHaveBeenCalledWith("m", "/f/t1/a.jpg");
  });

  it("names an image it can't mockPreview", async () => {
    mockPreview.mockReturnValue(null);
    const v = await render(<Row row={{ kind: "message", role: "user", text: "", images: ["/f/t1/gone.png"], key: "k2" }} />);
    expect(v.getByText("gone.png")).toBeTruthy();
  });
});

describe("links in chat", () => {
  it("makes a web address in your message tappable, opening it in the browser", async () => {
    const { Linking } = require("react-native");
    const open = jest.spyOn(Linking, "openURL").mockResolvedValue(true);
    const v = await render(<Row row={{ kind: "message", role: "user", text: "Look at https://herdr.dev/docs.", key: "u-link" }} />);
    await fireEvent.press(v.getByText("https://herdr.dev/docs"));
    expect(open).toHaveBeenCalledWith("https://herdr.dev/docs");
  });

  it("sends a file link from a reply to Files, and a web link to the browser", () => {
    const { Linking } = require("react-native");
    const open = jest.spyOn(Linking, "openURL").mockResolvedValue(true);
    const onFile = jest.fn();
    expect(openLink("</srv/x/STATE.md:12>", onFile)).toBe(false);
    expect(onFile).toHaveBeenCalledWith("/srv/x/STATE.md");
    openLink("https://github.com", onFile);
    expect(open).toHaveBeenCalledWith("https://github.com");
  });
});
