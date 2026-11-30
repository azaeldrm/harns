import { previewName } from "./sent-images";

jest.mock("expo-file-system", () => ({ Directory: jest.fn(), File: jest.fn(), Paths: {} }));

describe("sent image previews", () => {
  it("are cached under the machine, the terminal's folder and the name, so alike names stay apart", () => {
    expect(previewName("homelab-compute", "/home/a/.local/state/herdr-core/default/files/t129/shot.jpg")).toBe("homelab-compute~t129~shot.jpg");
    expect(previewName("homelab-compute", "/x/t7/shot.jpg")).not.toBe(previewName("homelab-compute", "/x/t8/shot.jpg"));
    expect(previewName("m", "/x/t1/my photo (1).png")).toBe("m~t1~my-photo--1-.png");
  });
});
