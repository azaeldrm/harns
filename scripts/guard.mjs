/**
 * Keeps the checks from taking a computer's memory: agents run them beside the person's own apps, and on a laptop with
 * many cores the tools' default of a worker per core needs more than it has.
 */
import { spawn, spawnSync } from "node:child_process";
import { connect, createServer } from "node:net";
import { availableParallelism, constants, freemem, totalmem } from "node:os";

const GB = 1 << 30;
/** Left for everything else running. */
const RESERVE = 3 * GB;
/** The most a Jest worker was seen to take in the app's tests (803 MB, December 2026). */
const PER_WORKER = 0.8 * GB;
/** What one worker and the tools around it need, so a busy computer still gets through, slowly. */
const LEAST = 2 * GB;
/** Where the running check is listening: the system frees it however the check ends, as it wouldn't a lock file. */
const PORT = 47613;
const HELLO = "harns check: ";

/** How many workers fit in `free` bytes with RESERVE left, at most one fewer than `cores`, at least one. */
export const workersFor = (free, cores) => Math.max(1, Math.min(cores - 1, Math.floor((free - RESERVE) / PER_WORKER)));

/** The most memory a check may take when `free` bytes are, so that it's what stops, not the person's apps. */
export const limitFor = free => Math.max(LEAST, free - RESERVE);

/** The memory that can be used now. macOS counts only untouched pages as free, so half of it all stands in there. */
const free = () => process.platform === "darwin" ? totalmem() / 2 : freemem();

/** The workers a tool may start now; inside a guarded check, those that fit in its limit. */
export function workers() {
  const limit = Number(process.env.HARNS_GUARDED);
  return workersFor(limit ? Math.min(limit + RESERVE, free() + RESERVE) : free(), availableParallelism());
}

/** Waits while another check runs, in any checkout on this computer; resolves with what ends this one's turn. */
export async function turn(port = PORT, say = console.log) {
  let told = false;
  for (;;) {
    const server = createServer(socket => { socket.on("error", () => {}); socket.write(`${HELLO}${process.cwd()}\n`); });
    const open = new Set();
    server.on("connection", socket => { open.add(socket); socket.on("close", () => open.delete(socket)); });
    const error = await new Promise(resolve => { server.once("error", resolve); server.listen(port, "127.0.0.1", () => resolve(null)); });
    if (!error) return () => { server.close(); for (const socket of open) socket.destroy(); };
    if (error.code !== "EADDRINUSE") return () => {};
    const running = await new Promise(resolve => {
      const socket = connect(port, "127.0.0.1");
      let heard = "";
      const quiet = setTimeout(() => { if (!heard) socket.destroy(); }, 3000);
      socket.on("data", data => {
        heard += data;
        if (!heard.startsWith(HELLO)) socket.destroy();
        else if (!told) { told = true; say(`Waiting for the check running in ${heard.slice(HELLO.length).trim()} to finish.`); }
      });
      socket.on("error", () => {});
      socket.on("close", () => { clearTimeout(quiet); resolve(heard ? heard.startsWith(HELLO) : null); });
    });
    if (running === false) return () => {};
    if (running === null) await new Promise(resolve => setTimeout(resolve, 500));
  }
}

/**
 * Called first by a script: runs the script again, alone (turn) and, where systemd can hold it to one, under a memory
 * limit, and ends as that run does. Returns at once inside such a run, and in CI, which has the computer to itself.
 */
export async function guard() {
  if (process.env.HARNS_GUARDED || process.env.CI) return;
  const done = await turn();
  const limit = Math.floor(limitFor(free()));
  const scope = ["--user", "--scope", "--quiet", "--collect", "-p", `MemoryMax=${limit}`, "-p", "MemorySwapMax=512M"];
  const limited = process.platform === "linux" && spawnSync("systemd-run", [...scope, "true"]).status === 0;
  const script = [process.execPath, ...process.argv.slice(1)];
  const [cmd, ...args] = limited ? ["systemd-run", ...scope, ...script] : script;
  const child = spawn(cmd, args, { stdio: "inherit", env: { ...process.env, HARNS_GUARDED: String(limit) } });
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, () => child.kill(signal));
  const { code, signal } = await new Promise(resolve => {
    child.on("error", () => resolve({ code: 1, signal: null }));
    child.on("exit", (code, signal) => resolve({ code, signal }));
  });
  done();
  if (signal === "SIGKILL" || signal === "SIGTERM" && limited) console.error(`\nThe check was stopped (${signal}), maybe at its memory limit of ${(limit / GB).toFixed(1)} GB: close something and run it again.`);
  process.exit(code ?? 128 + (constants.signals[signal] ?? 0));
}
