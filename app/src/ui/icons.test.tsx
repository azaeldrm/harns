import { render } from "@testing-library/react-native";
import { Icon } from "./Icon";
import { ICONS, type IconName } from "./icons.generated";
import { programLogoXml } from "./ProgramLogo";

describe("icons", () => {
  it("has the harns set plus the phone's own icons", () => {
    for (const n of ["bot-small", "terminal", "server", "folder", "branch", "paperclip", "camera", "clipboard", "bell", "info", "audio-lines"]) expect(ICONS).toHaveProperty(n);
  });
  it.each(Object.keys(ICONS) as IconName[])("%s renders", async (name) => {
    const view = await render(<Icon name={name} />);
    expect(view.getByLabelText(`icon ${name}`)).toBeTruthy();
  });
  it.each(["smartphone", "message", "mic", "gauge", "bell", "audio-lines", "server", "info"] as const)("overrides stroke-width on menu icon %s when strokeWidth is given", async (name) => {
    const view = await render(<Icon name={name} size={22} strokeWidth={1.6} />);
    const xml: string = view.getByLabelText(`icon ${name}`).props.xml;
    expect(xml).toContain('stroke-width="1.6"');
    expect(xml).not.toMatch(/stroke-width="(?!1\.6")/);
  });
  it("Pi uses the theme colour except in Lively", () => {
    expect(programLogoXml("pi", "#80868b", false).xml).not.toContain("rgb(228 138 122)");
    expect(programLogoXml("pi", "#80868b", true).xml).toContain("rgb(228 138 122)");
  });
  it("Claude Code is its own orange only in Lively", () => {
    expect(programLogoXml("claude-code", "#80868b", true).color).toBe("#d97757");
    expect(programLogoXml("claude-code", "#80868b", false).color).toBe("#80868b");
  });
});
