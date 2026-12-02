const { applySigning } = require("../plugins/with-release-signing");

const gradle = `android {
    signingConfigs {
        debug {
            storeFile file('debug.keystore')
        }
    }
    buildTypes {
        debug {
            signingConfig signingConfigs.debug
        }
        release {
            signingConfig signingConfigs.debug
            minifyEnabled false
        }
    }
}
`;

describe("release signing plugin (R15)", () => {
  it("release always uses harns's signing config, never the debug key", () => {
    const g = applySigning(gradle, "/nonexistent/keystore.properties");
    expect(g).toMatch(/release\s*\{\s*signingConfig signingConfigs\.release/);
    expect(g).toMatch(/debug\s*\{\s*signingConfig signingConfigs\.debug/);
  });
  it("a release task without the key fails the build", () => {
    const g = applySigning(gradle, "/nonexistent/keystore.properties");
    expect(g).toContain("throw new GradleException(\"harns release signing:");
    expect(g).toContain('file("/nonexistent/keystore.properties").exists()');
  });
  it("applies once", () => {
    const g = applySigning(gradle, "/k");
    expect(applySigning(g, "/k")).toBe(g);
  });
});
