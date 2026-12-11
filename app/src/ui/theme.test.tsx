import { act, render } from "@testing-library/react-native";
import { useEffect } from "react";
import { Text } from "react-native";
import { memoryBacking } from "@/storage/backing";
import { createSettingsStore } from "@/stores/settings";
import { ThemeProvider, mix, themeFor, useTheme } from "./theme";

describe("theme", () => {
  it("has the desktop colours per theme", () => {
    expect(themeFor("mono").c.accent).toBe("#c4c8ca");
    expect(themeFor("harns").c.accent).toBe("#5ccfcb");
    expect(themeFor("lively").c.accent).toBe("#e9aa35");
  });
  it("the chat font is the app font until one is chosen", () => {
    expect(themeFor("mono", "Serif").chatFont.ui).toBe("serif");
    const chosen = themeFor("mono", "Serif", "JetBrains Mono");
    expect([chosen.font.ui, chosen.chatFont.ui]).toEqual(["serif", "JetBrainsMono_400Regular"]);
  });
  it("mixes colours", () => {
    expect(mix("#ffffff", "#000000", 0.5)).toBe("#808080");
  });
  it("only Lively shows programs in their own colours", () => {
    expect(themeFor("mono").tintPrograms).toBe(true);
    expect(themeFor("lively").tintPrograms).toBe(false);
  });
  it("switching settings.colors changes the tokens without remounting children", async () => {
    const store = createSettingsStore(memoryBacking());
    let mounts = 0;
    function Probe() {
      const t = useTheme();
      useEffect(() => { mounts++; }, []);
      return <Text>{t.c.accent}</Text>;
    }
    function App() {
      const colors = store((s) => s.colors);
      return <ThemeProvider name={colors}><Probe /></ThemeProvider>;
    }
    const view = await render(<App />);
    expect(view.getByText("#c4c8ca")).toBeTruthy();
    await act(async () => store.getState().update({ colors: "harns" }));
    expect(view.getByText("#5ccfcb")).toBeTruthy();
    expect(mounts).toBe(1);
  });
});
