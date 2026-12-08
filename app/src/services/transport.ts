import { background } from "@/services/background";
/** A byte pipe to one machine's `hc connect`: a harns-ssh exec link in the app, a child process in integration tests. */
export type Transport = {
  write(bytes: Uint8Array): void;
  close(): void;
};
export type TransportEvents = { onData(bytes: Uint8Array): void; onClosed(reason: string): void };
export type OpenTransport = (events: TransportEvents) => Promise<Transport>;

const b64 = {
  encode: (bytes: Uint8Array) => { let s = ""; for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]); return btoa(s); },
  decode: (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0)),
};

/** The app's transport: a pinned, key-authenticated SSH link running `<hcPath> connect`. */
export function sshTransport(ssh: typeof import("harns-ssh").HarnsSsh, target: { id: string; host: string; port: number; user: string; alg: string; key: string; hcPath: string }): OpenTransport {
  return async ({ onData, onClosed }) => {
    const id = `${target.id}-${Date.now()}`;
    const data = ssh.addListener("onData", (e) => { if (e.id === id) onData(b64.decode(e.data)); });
    const closed = ssh.addListener("onClosed", (e) => { if (e.id === id) { data.remove(); closed.remove(); onClosed(e.reason); } });
    try {
      await ssh.openLink(id, target.host, target.port, target.user, target.alg, target.key, `${target.hcPath} connect`);
    } catch (e) {
      data.remove(); closed.remove();
      throw e;
    }
    return { write: (bytes) => ssh.write(id, b64.encode(bytes)), close: () => background(ssh.close(id)) };
  };
}
