// Copies Roar's third-party notices into Android assets so every release APK ships them alongside its native libraries.
const fs = require("fs");
const path = require("path");
const { withDangerousMod } = require("expo/config-plugins");

const FILES = [
  ["NOTICE", "roar-NOTICE.txt"],
  ["LICENSES.md", "roar-LICENSES.md"],
];

/** Copies Roar's NOTICE and LICENSES.md into `<platformProjectRoot>/app/src/main/assets/notices/`. */
function copyRoarNotices(platformProjectRoot, roarDir = path.dirname(require.resolve("roar/package.json"))) {
  const destDir = path.join(platformProjectRoot, "app/src/main/assets/notices");
  fs.mkdirSync(destDir, { recursive: true });
  for (const [srcName, destName] of FILES) {
    const src = path.join(roarDir, srcName);
    if (!fs.existsSync(src)) throw new Error(`with-roar-notices: missing ${src}`);
    fs.copyFileSync(src, path.join(destDir, destName));
  }
}

module.exports = function withRoarNotices(config) {
  return withDangerousMod(config, ["android", (cfg) => {
    copyRoarNotices(cfg.modRequest.platformProjectRoot);
    return cfg;
  }]);
};
module.exports.copyRoarNotices = copyRoarNotices;
