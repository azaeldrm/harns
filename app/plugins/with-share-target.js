// Puts harns in Android's share sheet: any file, photo or text sent from another app opens MainActivity, where the
// harns-share module picks it up and the app asks which agent it's for.
const { withAndroidManifest } = require("expo/config-plugins");

const filter = (action) => ({
  action: [{ $: { "android:name": action } }],
  category: [{ $: { "android:name": "android.intent.category.DEFAULT" } }],
  data: [{ $: { "android:mimeType": "*/*" } }],
});

module.exports = function withShareTarget(config) {
  return withAndroidManifest(config, (cfg) => {
    const app = cfg.modResults.manifest.application?.[0];
    const main = app?.activity?.find((a) => a.$["android:name"] === ".MainActivity");
    if (!main) throw new Error("with-share-target: no .MainActivity in the manifest");
    const actions = ["android.intent.action.SEND", "android.intent.action.SEND_MULTIPLE"];
    main["intent-filter"] = (main["intent-filter"] ?? []).filter((f) => !f.action?.some((a) => actions.includes(a.$["android:name"])));
    main["intent-filter"].push(...actions.map(filter));
    return cfg;
  });
};
