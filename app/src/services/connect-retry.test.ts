import { onceMore } from "./connect";

const fail = (code: string) => Object.assign(new Error(code), { code });
const noWait = async () => {};

describe("one retry when the machine was unreachable", () => {
  it("an unreachable step is tried once more and can succeed", async () => {
    const step = jest.fn().mockRejectedValueOnce(fail("unreachable")).mockResolvedValueOnce("ok");
    await expect(onceMore(step, noWait)).resolves.toBe("ok");
    expect(step).toHaveBeenCalledTimes(2);
  });
  it("a wrong password fails at once, not twice", async () => {
    const step = jest.fn().mockRejectedValue(fail("auth_failed"));
    await expect(onceMore(step, noWait)).rejects.toMatchObject({ code: "auth_failed" });
    expect(step).toHaveBeenCalledTimes(1);
  });
  it("still unreachable after the retry: the error comes through", async () => {
    const step = jest.fn().mockRejectedValue(fail("unreachable"));
    await expect(onceMore(step, noWait)).rejects.toMatchObject({ code: "unreachable" });
    expect(step).toHaveBeenCalledTimes(2);
  });
});
