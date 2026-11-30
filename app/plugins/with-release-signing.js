// Release APKs are signed with harns's own key from app/android-keys/keystore.properties (gitignored; the owner keeps
// it: every later update must be signed with the same key). A release build without that file fails; it never falls
// back to the debug key, which would make an APK the phone can't install over harns. Debug builds are unaffected.
const path = require("path");
const { withAppBuildGradle } = require("expo/config-plugins");

const PROPS = path.join(__dirname, "..", "android-keys", "keystore.properties");
const MARK = "// harns release signing";

/** The app's build.gradle with the release signing config (and the missing-key guard); unchanged if already applied. */
function applySigning(contents, props = PROPS) {
  if (contents.includes(MARK)) return contents;
  let g = contents.replace(/signingConfigs\s*\{/, `signingConfigs {
        ${MARK}
        release {
            def harnsKey = file(${JSON.stringify(props)})
            if (harnsKey.exists()) {
                def p = new Properties()
                harnsKey.withInputStream { p.load(it) }
                storeFile file(new File(${JSON.stringify(path.dirname(props))}, p['storeFile']))
                storePassword p['storePassword']
                keyAlias p['keyAlias']
                keyPassword p['keyPassword']
            }
        }`);
  g = g.replace(/(release\s*\{[^}]*?)signingConfig\s+signingConfigs\.debug/, "$1signingConfig signingConfigs.release");
  g += `
${MARK}: a release task without the key fails instead of signing with the debug key
gradle.taskGraph.whenReady { graph ->
    def release = graph.allTasks.any { it.project == project && it.name.toLowerCase().contains("release") }
    if (release && !file(${JSON.stringify(props)}).exists()) {
        throw new GradleException("harns release signing: ${props} is missing. Restore android-keys/ from your backup; release builds never use the debug key.")
    }
}
`;
  return g;
}

module.exports = function withReleaseSigning(config) {
  return withAppBuildGradle(config, (cfg) => { cfg.modResults.contents = applySigning(cfg.modResults.contents); return cfg; });
};
module.exports.applySigning = applySigning;
