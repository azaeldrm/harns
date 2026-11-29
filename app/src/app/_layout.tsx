import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";

/** The root stack: tabs, an agent's chat/terminal, New agent, Connect, and the sheets as modals. */
export default function RootLayout() {
  return (
    <>
      <StatusBar style="light" />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: "#080a0b" } }}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="agent/[machine]/[address]" />
        <Stack.Screen name="new" />
        <Stack.Screen name="connect" />
        <Stack.Screen name="agent-actions" options={{ presentation: "formSheet" }} />
        <Stack.Screen name="machine-card" options={{ presentation: "formSheet" }} />
        <Stack.Screen name="attach" options={{ presentation: "formSheet" }} />
        <Stack.Screen name="files" options={{ presentation: "formSheet" }} />
      </Stack>
    </>
  );
}
