import { render } from "@testing-library/react-native";
import { StyleSheet } from "react-native";
import { Text, inUiFont } from "./Text";
import { ThemeProvider, themeFor } from "./theme";

const face = (font: Parameters<typeof themeFor>[1], style: object) => StyleSheet.flatten(inUiFont(themeFor("mono", font).font, style));

describe("the interface font", () => {
  it("gives unstyled text the regular face, and a weight its own file (no faked bold)", () => {
    expect(face("Geist", {})).toMatchObject({ fontFamily: "Geist_400Regular", fontWeight: "normal" });
    expect(face("Geist", { fontWeight: "500" })).toMatchObject({ fontFamily: "Geist_500Medium", fontWeight: "normal" });
    expect(face("Geist", { fontWeight: "600" })).toMatchObject({ fontFamily: "Geist_600SemiBold", fontWeight: "normal" });
    expect(face("JetBrains Mono", { fontWeight: "bold" })).toMatchObject({ fontFamily: "JetBrainsMono_600SemiBold" });
  });

  it("uses the phone's own fonts for System and Serif", () => {
    expect(face("System", { fontWeight: "600" })).toMatchObject({ fontFamily: "sans-serif-medium" });
    expect(face("Serif", {})).toMatchObject({ fontFamily: "serif", fontWeight: "normal" });
    expect(face("Serif", { fontWeight: "600" })).toMatchObject({ fontFamily: "serif", fontWeight: "bold" });
  });

  it("leaves text in another font (code, the scenes) alone", () => {
    expect(face("Serif", { fontFamily: "GeistMono_400Regular" })).toMatchObject({ fontFamily: "GeistMono_400Regular" });
  });

  it("follows the setting through the theme", async () => {
    const view = await render(<ThemeProvider name="mono" font="Geist Mono"><Text style={{ fontWeight: "600" }}>Settings</Text></ThemeProvider>);
    expect(StyleSheet.flatten(view.getByText("Settings").props.style).fontFamily).toBe("GeistMono_600SemiBold");
  });
});
