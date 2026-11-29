import { Tabs } from "expo-router";

/** Bottom navigation: Machines · Past · Usage · Settings. */
export default function TabsLayout() {
  return (
    <Tabs screenOptions={{ headerShown: false, tabBarStyle: { backgroundColor: "#0e1012", borderTopColor: "#1a1d20" },
      tabBarActiveTintColor: "#dededb", tabBarInactiveTintColor: "#80868b" }}>
      <Tabs.Screen name="index" options={{ title: "Machines" }} />
      <Tabs.Screen name="past" options={{ title: "Past" }} />
      <Tabs.Screen name="usage" options={{ title: "Usage" }} />
      <Tabs.Screen name="settings" options={{ title: "Settings" }} />
    </Tabs>
  );
}
