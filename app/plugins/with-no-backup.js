// Keeps harns's data on this phone: no cloud backup and no phone-to-phone transfer. Its SSH key is sealed with an
// Android Keystore key that never leaves the phone, so a copy restored elsewhere can't be opened (the app would fail to
// sign in anywhere until its data was cleared). On Android 12+ allowBackup="false" stops only the cloud backup; the
// data extraction rules below leave every domain out of both. A new phone starts fresh: add its machines again.
const fs = require("fs");
const path = require("path");
const { withAndroidManifest, withDangerousMod } = require("expo/config-plugins");

const DOMAINS = ["root", "file", "database", "sharedpref", "external", "device_root", "device_file", "device_database", "device_sharedpref"];
const excluded = DOMAINS.map((d) => `        <exclude domain="${d}" path="." />`).join("\n");
const RULES = `<?xml version="1.0" encoding="utf-8"?>
<data-extraction-rules>
    <cloud-backup>
${excluded}
    </cloud-backup>
    <device-transfer>
${excluded}
    </device-transfer>
</data-extraction-rules>
`;

module.exports = function withNoBackup(config) {
  config = withAndroidManifest(config, (cfg) => {
    const app = cfg.modResults.manifest.application?.[0];
    if (!app) throw new Error("with-no-backup: no <application> in the manifest");
    app.$["android:allowBackup"] = "false";
    app.$["android:dataExtractionRules"] = "@xml/data_extraction_rules";
    return cfg;
  });
  return withDangerousMod(config, ["android", (cfg) => {
    const dir = path.join(cfg.modRequest.platformProjectRoot, "app/src/main/res/xml");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "data_extraction_rules.xml"), RULES);
    return cfg;
  }]);
};
