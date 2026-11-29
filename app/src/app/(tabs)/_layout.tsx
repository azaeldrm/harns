import { Tabs } from "expo-router";
import { Icon, type IconName } from "@/ui/Icon";
import { useTheme } from "@/ui/theme";

const TABS: { name: string; title: string; icon: IconName }[] = [
  { name: "index", title: "Machines", icon: "server" },
  { name: "past", title: "Past", icon: "clock" },
  { name: "usage", title: "Usage", icon: "coins" },
  { name: "settings", title: "Settings", icon: "settings" },
];

/** Bottom navigation: Machines · Past · Usage · Settings, in the theme's surface with harns's icons. */
export default function TabsLayout() {
  const t = useTheme();
  return (
    <Tabs screenOptions={{ headerShown: false, tabBarStyle: { backgroundColor: t.c.surface, borderTopColor: t.c.lineSoft, height: 64 },
      tabBarActiveTintColor: t.c.foreground, tabBarInactiveTintColor: t.c.idle, tabBarLabelStyle: { fontFamily: t.font.ui, fontSize: 11.5 } }}>
      {TABS.map((tab) => (
        <Tabs.Screen key={tab.name} name={tab.name} options={{ title: tab.title, tabBarIcon: ({ color }) => <Icon name={tab.icon} size={20} color={String(color)} /> }} />
      ))}
    </Tabs>
  );
}
