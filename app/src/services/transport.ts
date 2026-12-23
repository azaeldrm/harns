import { base64ToBytes, bytesToBase64 } from "@/services/base64";
import { background } from "@/services/background";
/** A byte pipe to one machine's `hc connect`: a harns-ssh exec link in the app, a child process in integration tests. */
export type Transport = {
  write(bytes: Uint8Array): void;
  close(): void;
};
export type TransportEvents = { onData(bytes: Uint8Array): void; onClosed(reason: string): void };
export type OpenTransport = (events: TransportEvents) => Promise<Transport>;

const b64 = { encode: bytesToBase64, decode: base64ToBytes };

/** The app's transport: a pinned, key-authenticated SSH link running `<hcPath> connect`. */
export function sshTransport(ssh: typeof import("harns-ssh").HarnsSsh, target: { id: string; host: string; port: number; user: string; alg: string; key: string; hcPath: string }): OpenTransport {
  return nativeTransport(ssh, target.id, (id) => ssh.openLink(id, target.host, target.port, target.user, target.alg, target.key, `${target.hcPath} connect`));
}

/** This phone's transport: the same `hc connect`, run on the phone itself. */
export function phoneTransport(phone: typeof import("harns-phone").HarnsPhone, machineId: string): OpenTransport {
  return nativeTransport(phone, machineId, (id) => phone.openLink(id));
}

/** What the two native modules share: a link named by an id, whose bytes and end arrive as events. */
type NativeLinks = {
  write(id: string, base64: string): void;
  close(id: string): Promise<void>;
  addListener(event: "onData", fn: (e: { id: string; data: string }) => void): { remove(): void };
  addListener(event: "onClosed", fn: (e: { id: string; reason: string }) => void): { remove(): void };
};

function nativeTransport(native: NativeLinks, machineId: string, openLink: (id: string) => Promise<void>): OpenTransport {
  return async ({ onData, onClosed }) => {
    const id = `${machineId}-${Date.now()}`;
    const data = native.addListener("onData", (e) => { if (e.id === id) onData(b64.decode(e.data)); });
    const closed = native.addListener("onClosed", (e) => { if (e.id === id) { data.remove(); closed.remove(); onClosed(e.reason); } });
    try {
      await openLink(id);
    } catch (e) {
      data.remove(); closed.remove();
      throw e;
    }
    return { write: (bytes) => native.write(id, b64.encode(bytes)), close: () => background(native.close(id)) };
  };
}
