import { linkTarget, splitUrls } from "./links";

describe("chat links", () => {
  it("opens web and mail addresses outside the app", () => {
    expect(linkTarget("https://github.com/azaeldrm/harns/pull/71")).toEqual({ kind: "web", url: "https://github.com/azaeldrm/harns/pull/71" });
    expect(linkTarget("mailto:a@b.c")).toEqual({ kind: "web", url: "mailto:a@b.c" });
  });

  it("reads file links the way agents write them", () => {
    expect(linkTarget("/srv/code/harns/docs/STATE.md:88")).toEqual({ kind: "file", path: "/srv/code/harns/docs/STATE.md" });
    expect(linkTarget("</srv/Knowledge Base/BACKLOG.md:188>")).toEqual({ kind: "file", path: "/srv/Knowledge Base/BACKLOG.md" });
    expect(linkTarget("file:///srv/x/a%20b.md#L3")).toEqual({ kind: "file", path: "/srv/x/a b.md" });
    expect(linkTarget("web/main.js")).toEqual({ kind: "file", path: "web/main.js" });
  });

  it("ignores anchors, folders and schemes it can't follow", () => {
    expect(linkTarget("#usage")).toBeNull();
    expect(linkTarget("/srv/code/")).toBeNull();
    expect(linkTarget("slack://open")).toBeNull();
  });

  it("picks bare addresses out of text, leaving punctuation outside", () => {
    expect(splitUrls("See https://herdr.dev/docs. Then (https://en.wikipedia.org/wiki/Foo_(bar)) ok")).toEqual([
      { text: "See " }, { text: "https://herdr.dev/docs", url: "https://herdr.dev/docs" }, { text: ". Then (" },
      { text: "https://en.wikipedia.org/wiki/Foo_(bar)", url: "https://en.wikipedia.org/wiki/Foo_(bar)" }, { text: ") ok" },
    ]);
    expect(splitUrls("no links here")).toEqual([{ text: "no links here" }]);
  });
});
