import { HarnsSsh } from "harns-ssh";
import { checkHc, connectWithPassword } from "./connect";

const ssh = HarnsSsh as unknown as Record<string, jest.Mock>;

/** Makes openLink "print" `out` then close, for execOnce. */
function linkPrints(out: string) {
  const listeners: Record<string, ((e: any) => void)[]> = {};
  ssh.addListener.mockImplementation((ev: string, fn: (e: any) => void) => { (listeners[ev] ??= []).push(fn); return { remove: () => { listeners[ev] = listeners[ev].filter((f) => f !== fn); } }; });
  ssh.openLink.mockImplementation(async (id: string) => {
    setTimeout(() => { listeners.onData?.forEach((f) => f({ id, data: btoa(out) })); listeners.onClosed?.forEach((f) => f({ id, reason: "eof" })); }, 0);
  });
}

describe("connect", () => {
  beforeEach(() => jest.clearAllMocks());

  it("password once: pins the host key, bootstraps, checks hc, and returns the machine without the password", async () => {
    linkPrints("hc 0.1.18\n");
    const machine = await connectWithPassword(HarnsSsh as never, "homelab-media", "azael", "s3cret");
    expect(ssh.probeHostKey).toHaveBeenCalled();
    expect(ssh.bootstrap.mock.calls[0].slice(2, 4)).toEqual(["azael", "s3cret"]);
    expect(machine).toMatchObject({ id: "homelab-media", user: "azael", hostKey: { alg: "ssh-ed25519" } });
    expect(JSON.stringify(machine)).not.toContain("s3cret");
  });

  it("a machine without hc isn't added: hc_missing", async () => {
    linkPrints("HC_MISSING\n");
    await expect(checkHc(HarnsSsh as never, { host: "h", port: 22, user: "u", hostKey: { alg: "a", key: "k" } })).rejects.toMatchObject({ code: "hc_missing" });
  });

  it("a wrong password surfaces auth_failed and adds nothing", async () => {
    ssh.bootstrap.mockRejectedValueOnce(Object.assign(new Error("Wrong user or password"), { code: "auth_failed" }));
    await expect(connectWithPassword(HarnsSsh as never, "homelab", "azael", "nope")).rejects.toMatchObject({ code: "auth_failed" });
  });
});
