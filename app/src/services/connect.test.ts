import { HarnsSsh } from "harns-ssh";
import { execFileSync } from "child_process";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { connectWithPassword, FIND_HC, findHc } from "./connect";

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
    linkPrints("/home/amber/.local/bin/hc\nhc 0.1.18\n");
    const machine = await connectWithPassword(HarnsSsh as never, "hilltop-media", "amber", "s3cret");
    expect(ssh.probeHostKey).toHaveBeenCalled();
    expect(ssh.bootstrap.mock.calls[0].slice(2, 4)).toEqual(["amber", "s3cret"]);
    expect(machine).toMatchObject({ id: "hilltop-media", user: "amber", hostKey: { alg: "ssh-ed25519" }, hcPath: "~/.local/bin/hc" });
    expect(JSON.stringify(machine)).not.toContain("s3cret");
  });

  const target = { host: "h", port: 22, user: "u", hostKey: { alg: "a", key: "k" } };

  it("a machine without hc isn't added: hc_missing", async () => {
    linkPrints("HC_MISSING\n");
    await expect(findHc(HarnsSsh as never, target)).rejects.toMatchObject({ code: "hc_missing" });
  });

  it("an hc installed elsewhere is run from there, whatever a login shell prints first", async () => {
    linkPrints("Welcome!\n/opt/homebrew/bin/hc\nhc 0.1.23\n");
    expect(await findHc(HarnsSsh as never, target)).toBe("/opt/homebrew/bin/hc");
  });

  it("the search finds hc in ~/.local/bin first, then on PATH", () => {
    const home = mkdtempSync(join(tmpdir(), "harns-find-hc-"));
    const put = (dir: string, version: string) => { mkdirSync(join(home, dir), { recursive: true }); writeFileSync(join(home, dir, "hc"), `#!/bin/sh\necho "hc ${version}"\n`); chmodSync(join(home, dir, "hc"), 0o755); };
    const run = () => execFileSync("sh", ["-c", FIND_HC], { env: { NODE_ENV: "test", HOME: home, PATH: `${home}/bin:/usr/bin:/bin` } }).toString();
    try {
      put("bin", "0.1.20");
      expect(run()).toBe(`${home}/bin/hc\nhc 0.1.20\n`);
      put(".local/bin", "0.1.23");
      expect(run()).toBe(`${home}/.local/bin/hc\nhc 0.1.23\n`);
    } finally { rmSync(home, { recursive: true }); }
  });

  it("a wrong password surfaces auth_failed and adds nothing", async () => {
    ssh.bootstrap.mockRejectedValueOnce(Object.assign(new Error("Wrong user or password"), { code: "auth_failed" }));
    await expect(connectWithPassword(HarnsSsh as never, "hilltop", "amber", "nope")).rejects.toMatchObject({ code: "auth_failed" });
  });
});
