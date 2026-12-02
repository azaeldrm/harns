// EAS's Android worker killed the Gradle daemon twice while several C++ builds (Skia, Reanimated, MMKV, expo-modules)
// ran at once. Fewer tasks in parallel and a defined heap keep the build inside the worker's memory.
const { withGradleProperties } = require("expo/config-plugins");

const SETTINGS = {
  "org.gradle.jvmargs": "-Xmx3g -XX:MaxMetaspaceSize=768m -XX:+HeapDumpOnOutOfMemoryError",
  "org.gradle.parallel": "false",
  "org.gradle.workers.max": "2",
};

module.exports = function withGradleMemory(config) {
  return withGradleProperties(config, (cfg) => {
    for (const [key, value] of Object.entries(SETTINGS)) {
      cfg.modResults = cfg.modResults.filter((p) => !(p.type === "property" && p.key === key));
      cfg.modResults.push({ type: "property", key, value });
    }
    return cfg;
  });
};
