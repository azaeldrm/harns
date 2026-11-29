// Release APKs are signed with harns's own key when app/android-keys/keystore.properties exists (gitignored; the owner
// keeps it: every later update must be signed with the same key). Without it, release builds keep Expo's default
// (the debug key), which is fine for the emulator but not for the phone.
const fs = require("fs");
const path = require("path");
const { withAppBuildGradle } = require("expo/config-plugins");

const PROPS = path.join(__dirname, "..", "android-keys", "keystore.properties");
const MARK = "// harns release signing";

module.exports = function withReleaseSigning(config) {
  return withAppBuildGradle(config, (cfg) => {
    if (!fs.existsSync(PROPS) || cfg.modResults.contents.includes(MARK)) return cfg;
    let g = cfg.modResults.contents;
    g = g.replace(/signingConfigs\s*\{/, `signingConfigs {
        ${MARK}
        release {
            def p = new Properties()
            file(${JSON.stringify(PROPS)}).withInputStream { p.load(it) }
            storeFile file(new File(${JSON.stringify(path.dirname(PROPS))}, p['storeFile']))
            storePassword p['storePassword']
            keyAlias p['keyAlias']
            keyPassword p['keyPassword']
        }`);
    g = g.replace(/(release\s*\{[^}]*?)signingConfig\s+signingConfigs\.debug/, "$1signingConfig signingConfigs.release");
    cfg.modResults.contents = g;
    return cfg;
  });
};
