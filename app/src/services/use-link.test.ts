import { act, renderHook } from "@testing-library/react-native";
import { useMachines } from "@/stores";
import { links } from "./links";
import { useLink } from "./use-link";

describe("useLink", () => {
  it("gives the connection once the link comes up, and re-renders then", async () => {
    const conn = { call: jest.fn() };
    jest.spyOn(links, "service").mockReturnValue({ conn } as never);
    useMachines.getState().add({ id: "ml", name: "homelab-media", user: "a", hostKey: { alg: "ssh-ed25519", key: "K", sha256: "s" } } as never);
    useMachines.getState().setState("ml", "connecting");
    const h = await renderHook(() => useLink("ml"));
    expect(h.result.current).toBeUndefined();
    await act(async () => useMachines.getState().setState("ml", "connected"));
    expect(h.result.current).toBe(conn);
    await act(async () => useMachines.getState().setState("ml", "offline"));
    expect(h.result.current).toBeUndefined();
  });
});
