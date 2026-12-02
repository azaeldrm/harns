/** What each SSH error code means to the person, and whether the Connect form stays open to retry. */
export const SSH_ERRORS: Record<string, { message: string; retry: boolean }> = {
  auth_failed: { message: "Wrong user or password.", retry: true },
  unreachable: { message: "Can't reach that machine. Is it on, and on your tailnet?", retry: true },
  timeout: { message: "The machine didn't answer in time.", retry: true },
  host_key_changed: { message: "This machine's host key changed. harns won't connect until you re-pin it in Settings → Machines.", retry: false },
  bootstrap_failed: { message: "Signed in, but couldn't add harns's key on the machine.", retry: true },
  hc_missing: { message: "hc isn't installed on this machine.", retry: false },
  incompatible: { message: "This machine's hc is too old or too new for harns.", retry: false },
  closed: { message: "The connection closed.", retry: true },
};

export function sshErrorMessage(e: unknown, machine?: string): { code: string; message: string; retry: boolean } {
  const code = (e as { code?: string })?.code ?? "unreachable";
  const known = SSH_ERRORS[code] ?? { message: (e as Error)?.message ?? "Something went wrong.", retry: true };
  const message = code === "hc_missing" && machine ? `hc isn't installed on ${machine}.` : known.message;
  return { code, message, retry: known.retry };
}
