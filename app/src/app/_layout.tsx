import { Geist_400Regular, Geist_500Medium, Geist_600SemiBold } from "@expo-google-fonts/geist";
import { GeistMono_400Regular, GeistMono_500Medium, GeistMono_600SemiBold } from "@expo-google-fonts/geist-mono";
import { JetBrainsMono_400Regular, JetBrainsMono_500Medium, JetBrainsMono_600SemiBold } from "@expo-google-fonts/jetbrains-mono";
import { useFonts } from "expo-font";
import * as SplashScreen from "expo-splash-screen";
import { useEffect } from "react";
import { Appearance } from "react-native";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { links, setCoalesceTerminals } from "@/services/links";
import { startKeys } from "@/services/keys";
import { notifier } from "@/services/needs-you";
import { startPast } from "@/services/past-controller";
import { startShareIntake } from "@/services/share";
import { startQueue } from "@/services/queue";
import { startUsage } from "@/services/usage-controller";
import { askWatchPermissionsOnce } from "@/services/watch-permissions";
import { watcher } from "@/services/watcher";
import { settingsDamaged } from "@/storage/mmkv";
import { useSettings } from "@/stores";
import { Splash } from "@/ui/motion/Splash";
import { DamagedScreen } from "@/ui/screens/DamagedScreen";
import { ShareSheet } from "@/ui/screens/ShareSheet";
import { sheetOptions, stackOptions } from "@/ui/still";
import { ThemeProvider, themeFor } from "@/ui/theme";

// Android's still splash stays until the animated one is drawn over it (fonts loaded), so there's no blank frame
SplashScreen.preventAutoHideAsync().catch(() => {});
const hideNativeSplash = () => {
  // under E Ink the still splash goes at once, without Android's 400 ms fade
  if (useSettings.getState().colors === "eink") SplashScreen.setOptions({ duration: 0 });
  SplashScreen.hide();
};

/** Harns, unless its settings are damaged: nothing may start on empty ones. */
export default function RootLayout() { return settingsDamaged() ? <DamagedScreen onShown={hideNativeSplash} /> : <App />; }

/** The root stack: tabs, an agent's chat/terminal, New agent, Connect, and the sheets as modals; themed from settings. */
function App() {
  const colors = useSettings((s) => s.colors);
  const font = useSettings((s) => s.appFont);
  const chatFont = useSettings((s) => s.chatFont);
  const [fontsLoaded] = useFonts({
    Geist_400Regular, Geist_500Medium, Geist_600SemiBold,
    GeistMono_400Regular, GeistMono_500Medium, GeistMono_600SemiBold,
    JetBrainsMono_400Regular, JetBrainsMono_500Medium, JetBrainsMono_600SemiBold,
  });
  const { eink, c: { background: bg } } = themeFor(colors);
  // E Ink repaints on every change: hc's terminals reach the store at most once a second
  useEffect(() => setCoalesceTerminals(eink), [eink]);
  // Android's own parts (the keyboard, text selection, dialogs) follow app.json's dark, so ask for light under E Ink
  useEffect(() => {
    if (!eink) return;
    Appearance.setColorScheme("light");
    return () => Appearance.setColorScheme("dark");
  }, [eink]);
  useEffect(() => { links.start(); notifier.start(); watcher.start(); askWatchPermissionsOnce(); startPast(); startUsage(); const stopQueue = startQueue(); return stopQueue; }, []);
  useEffect(startKeys, []);
  // shares wait for the fonts (the sheet draws in them), so start after they load
  useEffect(() => (fontsLoaded ? startShareIntake() : undefined), [fontsLoaded]);
  if (!fontsLoaded) return null;
  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: bg }}>
      <ThemeProvider name={colors} font={font} chatFont={chatFont}>
        <StatusBar style={eink ? "dark" : "light"} />
        <Stack screenOptions={stackOptions(eink, bg)}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="agent/[machine]/[address]" />
          <Stack.Screen name="new" />
          <Stack.Screen name="connect" />
          <Stack.Screen name="agent-actions" options={sheetOptions(eink, { sheetAllowedDetents: "fitToContents" as const, sheetGrabberVisible: true })} />
          {/* full height, not fitToContents: its details arrive after it opens, and the sheet doesn't always grow with them */}
          <Stack.Screen name="machine-card" options={sheetOptions(eink, { sheetAllowedDetents: [1], sheetGrabberVisible: true })} />
          <Stack.Screen name="attach" options={sheetOptions(eink, { sheetAllowedDetents: "fitToContents" as const, sheetGrabberVisible: true })} />
          <Stack.Screen name="files" options={sheetOptions(eink, {})} />
        </Stack>
        <ShareSheet />
        <Splash onShown={hideNativeSplash} />
      </ThemeProvider>
    </GestureHandlerRootView>
  );
}
