import { SSH_ERRORS, sshErrorMessage } from "./ssh-errors";

describe("SSH error messages", () => {
  it.each(Object.keys(SSH_ERRORS))("%s has a message", (code) => {
    expect(sshErrorMessage({ code }).message.length).toBeGreaterThan(5);
  });
  it("names the machine when hc is missing", () => {
    expect(sshErrorMessage({ code: "hc_missing" }, "homelab-nas").message).toBe("hc isn't installed on homelab-nas.");
  });
  it("a changed host key can't be retried from the form", () => {
    expect(sshErrorMessage({ code: "host_key_changed" }).retry).toBe(false);
  });
  it("unknown errors keep their message and allow a retry", () => {
    expect(sshErrorMessage(new Error("boom"))).toEqual({ code: "unreachable", message: "Can't reach that machine. Is it on, and on your tailnet?", retry: true });
  });
});
