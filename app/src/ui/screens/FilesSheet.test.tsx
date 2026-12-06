import { act, fireEvent, render } from "@testing-library/react-native";
import * as files from "@/services/files";
import { links } from "@/services/links";
import { useMachines, useTerminals } from "@/stores";
import { FilesSheet } from "./FilesSheet";

let mockTab = "changes";
jest.mock("expo-router", () => ({ router: { push: jest.fn() }, useLocalSearchParams: () => ({ machine: "m1", address: "t1", tab: mockTab }) }));
jest.mock("@/services/files", () => ({ ...jest.requireActual("@/services/files"), changes: jest.fn(), fileDiff: jest.fn(), listDir: jest.fn(), pullRequest: jest.fn(), readFile: jest.fn() }));
const api = jest.mocked(files);

const inFolder = (cwd: string) => useTerminals.setState({ byMachine: { m1: { seq: 1, terminals: { t1: { address: "t1", cwd } } } } } as never);
/** A promise the test settles. */
const later = <T,>() => { let done!: (v: T) => void; const promise = new Promise<T>((r) => { done = r; }); return { promise, done: (v: T) => act(async () => { done(v); }) }; };

beforeEach(() => {
  mockTab = "changes";
  jest.spyOn(links, "service").mockReturnValue({ conn: {} } as never);
  useMachines.setState({ states: { m1: { state: "connected" } } });
  inFolder("/a");
  api.changes.mockImplementation(async (_c, cwd) => [{ path: `in${cwd.replace("/", "-")}.ts`, status: "M", added: 1, removed: 0 }]);
  api.pullRequest.mockImplementation(async (_c, cwd) => ({ number: 1, title: `from ${cwd}`, state: "OPEN", url: "u" }));
  api.listDir.mockResolvedValue([{ name: "one.ts", path: "/a/one.ts", dir: false }, { name: "two.ts", path: "/a/two.ts", dir: false }]);
});

describe("when the agent moves to another folder", () => {
  it("reads that folder's changes", async () => {
    const v = await render(<FilesSheet />);
    expect(await v.findByLabelText("change in-a.ts")).toBeTruthy();
    await act(async () => { inFolder("/b"); });
    expect(await v.findByLabelText("change in-b.ts")).toBeTruthy();
    expect(v.queryByLabelText("change in-a.ts")).toBeNull();
  });
  it("looks up that folder's pull request", async () => {
    mockTab = "pr";
    const v = await render(<FilesSheet />);
    expect(await v.findByText(/from \/a/)).toBeTruthy();
    await act(async () => { inFolder("/b"); });
    expect(await v.findByText(/from \/b/)).toBeTruthy();
  });
});

describe("a reply that comes after the person moved on", () => {
  it("doesn't reopen a file that was closed, or replace the one opened since", async () => {
    mockTab = "files";
    const one = later<string>(), two = later<string>();
    api.readFile.mockImplementation((_c, p) => (p.endsWith("one.ts") ? one : two).promise);
    const v = await render(<FilesSheet />);
    await fireEvent.press(await v.findByLabelText("file one.ts"));
    await fireEvent.press(v.getByLabelText("Back to files"));
    await fireEvent.press(v.getByLabelText("file two.ts"));
    await two.done("second file");
    await one.done("first file");
    expect(v.getByText("second file")).toBeTruthy();
    expect(v.queryByText("first file")).toBeNull();
  });
  it("doesn't reopen a diff that was closed", async () => {
    const diff = later<files.Hunk[]>();
    api.fileDiff.mockReturnValue(diff.promise);
    const v = await render(<FilesSheet />);
    await fireEvent.press(await v.findByLabelText("change in-a.ts"));
    await fireEvent.press(v.getByLabelText("Back to changes"));
    await diff.done([]);
    expect(v.queryByLabelText("Back to changes")).toBeNull();
  });
});
