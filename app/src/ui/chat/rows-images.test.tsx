import { render } from "@testing-library/react-native";
import { ChatMachine, Row } from "./rows";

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
