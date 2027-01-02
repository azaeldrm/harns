// The Python programs core/ keeps in JavaScript strings and sends with `python3 -c`, built as the app and the desktop
// build them: scripts/lint-python.mjs runs ruff over each, since no Python file holds them.
import { TOKEN_PROBE } from "../core/model/token-usage.js";
import { linux as detailsLinux, macos as detailsMacos } from "../core/probes/details-probe.js";
import { linuxProbe, macosProbe, pythonAccountProbe } from "../core/probes/probes.js";
import { gpuQueries } from "../core/probes/gpus.js";
import { batchProgram, compressedReader, compressProgram, readerFromFile, readerFromFolder, readerProgram } from "../core/model/chat/session.js";

/** name → program text */
export const EMBEDDED = {
  "core/model/token-usage.js TOKEN_PROBE": TOKEN_PROBE,
  "core/probes/details-probe.js linux": detailsLinux,
  "core/probes/details-probe.js macos": detailsMacos,
  "core/probes/probes.js linuxProbe": linuxProbe(gpuQueries("linux")),
  "core/probes/probes.js macosProbe": macosProbe(gpuQueries("macos")),
  "core/probes/probes.js pythonAccountProbe": pythonAccountProbe(["Claude", "Codex", "Antigravity"]),
  "core/model/chat/session.js readerProgram": readerProgram(compressedReader("eJwDAAAAAAE=")),
  "core/model/chat/session.js readerFromFile": readerProgram(readerFromFile("L3RtcC9yLnB5", "read_session_x")),
  "core/model/chat/session.js readerFromFolder (all)": readerProgram(readerFromFolder("L3RtcC9y", "all")),
  "core/model/chat/session.js compressProgram (poll)": compressProgram("L3RtcC9y", "poll"),
  "core/model/chat/session.js compressProgram (skills)": compressProgram("L3RtcC9y", "skills"),
  "core/model/chat/session.js compressProgram (daemon)": compressProgram("L3RtcC9y", "daemon"),
  "core/model/chat/session.js batchProgram": batchProgram(compressedReader("eJwDAAAAAAE=")),
};
