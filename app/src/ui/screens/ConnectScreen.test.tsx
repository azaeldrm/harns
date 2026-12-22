import { act, fireEvent, render } from "@testing-library/react-native";
import { Dimensions, StyleSheet } from "react-native";
import { HarnsSsh } from "harns-ssh";
import { mmkvBacking } from "@/storage/mmkv";
import { useMachines } from "@/stores";
import { ConnectScreen } from "./ConnectScreen";

jest.mock("expo-router", () => ({ router: { replace: jest.fn(), push: jest.fn() } }));
jest.mock("@/services/connect", () => {
  const actual = jest.requireActual("@/services/connect");
  return { ...actual, connectWithPassword: jest.fn(actual.connectWithPassword) };
});
const { connectWithPassword } = jest.requireMock("@/services/connect");
const PASSWORD = "correct-horse-battery";
const MACHINE = { id: "box", name: "box", user: "me", hostKey: { alg: "ssh-ed25519", key: "AAAA", sha256: "SHA256:x" }, hcPath: "hc" };

/** Fills in the form and connects; returns everything the app wrote to storage meanwhile, and what it logged. */
async function connect() {
  const wrote: string[] = [];
  const store = mmkvBacking(), set = store.set;
  jest.spyOn(store, "set").mockImplementation((k, v) => { wrote.push(`${k}=${v}`); set(k, v); });
  for (const m of ["log", "warn", "error"] as const) jest.spyOn(console, m).mockImplementation((...a) => { wrote.push(a.map(String).join(" ")); });
  const v = await render(<ConnectScreen />);
  await fireEvent.changeText(v.getByLabelText("Password"), PASSWORD);
  for (const [label, text] of [["Machine", "box"], ["User", "me"]]) await fireEvent.changeText(v.getByTestId(`field-${label.toLowerCase()}`), text);
  await fireEvent.press(v.getByLabelText("Connect this machine"));
  return { v, wrote };
}

describe("a machine's password is used once and kept nowhere", () => {
  beforeEach(() => { useMachines.setState({ machines: [], states: {} }); });
  afterEach(() => jest.restoreAllMocks());

  it("connected: the machine is saved without it, and the field is emptied", async () => {
    connectWithPassword.mockImplementationOnce(async (_ssh: typeof HarnsSsh, _name: string, _user: string, password: string) => { expect(password).toBe(PASSWORD); return MACHINE; });
    const { v, wrote } = await connect();
    expect(wrote.some((w) => w.includes('"box"'))).toBe(true);
    expect(wrote.filter((w) => w.includes(PASSWORD))).toEqual([]);
    expect(v.getByLabelText("Password").props.value).toBe("");
  });
  it("refused: nothing is saved, and it isn't in the error", async () => {
    connectWithPassword.mockRejectedValueOnce(Object.assign(new Error("Wrong user or password"), { code: "auth_failed" }));
    const { v, wrote } = await connect();
    expect(wrote.filter((w) => w.includes(PASSWORD) || w.includes('"box"'))).toEqual([]);
    expect(v.getByText(/Wrong user or password/)).toBeTruthy();
    expect(v.queryByText(new RegExp(PASSWORD))).toBeNull();
  });
});

it("adding a machine is the same centred column as Settings in a wide window", async () => {
  const was = { window: Dimensions.get("window"), screen: Dimensions.get("screen") };
  const size = (width: number, height: number) => { const d = { width, height, scale: 2, fontScale: 1 }; Dimensions.set({ window: d, screen: d }); };
  size(412, 915);
  const v = await render(<ConnectScreen />);
  const pad = () => StyleSheet.flatten(v.getByLabelText("Connect").props.contentContainerStyle).paddingHorizontal;
  expect(pad()).toBe(20);
  await act(async () => size(1280, 800));
  expect(pad()).toBe(270);
  await act(async () => Dimensions.set(was));
});
