import { Geist_400Regular, Geist_500Medium, Geist_600SemiBold } from "@expo-google-fonts/geist";
import { GeistMono_400Regular } from "@expo-google-fonts/geist-mono";
import { JetBrainsMono_400Regular } from "@expo-google-fonts/jetbrains-mono";
import { useFonts } from "expo-font";
import { useEffect } from "react";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { links } from "@/services/links";
import { notifier } from "@/services/needs-you";
import { startPast } from "@/services/past-controller";
import { startUsage } from "@/services/usage-controller";
import { askWatchPermissionsOnce } from "@/services/watch-permissions";
import { watcher } from "@/services/watcher";
import { useSettings } from "@/stores";
import { ThemeProvider, themeFor } from "@/ui/theme";

/** The root stack: tabs, an agent's chat/terminal, New agent, Connect, and the sheets as modals; themed from settings. */
export default function RootLayout() {
  const colors = useSettings((s) => s.colors);
  const [fontsLoaded] = useFonts({ Geist_400Regular, Geist_500Medium, Geist_600SemiBold, GeistMono_400Regular, JetBrainsMono_400Regular });
  const bg = themeFor(colors).c.background;
  useEffect(() => { links.start(); notifier.start(); watcher.start(); askWatchPermissionsOnce(); startPast(); startUsage(); }, []);
  if (!fontsLoaded) return null;
  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: bg }}>
      <ThemeProvider name={colors}>
        <StatusBar style="light" />
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: bg } }}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="agent/[machine]/[address]" />
          <Stack.Screen name="new" />
          <Stack.Screen name="connect" />
          <Stack.Screen name="agent-actions" options={{ presentation: "formSheet" }} />
          <Stack.Screen name="machine-card" options={{ presentation: "formSheet" }} />
          <Stack.Screen name="attach" options={{ presentation: "formSheet" }} />
          <Stack.Screen name="files" options={{ presentation: "formSheet" }} />
        </Stack>
      </ThemeProvider>
    </GestureHandlerRootView>
  );
}
