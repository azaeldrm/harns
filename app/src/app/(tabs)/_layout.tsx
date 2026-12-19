import { Tabs } from "expo-router";
import { Pressable, View, type PressableProps } from "react-native";
import { Icon, type IconName } from "@/ui/Icon";
import { useTheme } from "@/ui/theme";

const TABS: { name: string; title: string; icon: IconName }[] = [
  { name: "index", title: "Machines", icon: "server" },
  { name: "stats", title: "Stats", icon: "gauge" },
  { name: "past", title: "Past", icon: "clock" },
  { name: "settings", title: "Settings", icon: "settings" },
];

/** E Ink: a tab without Android's ripple. */
const StillTab = ({ android_ripple: _ripple, ...props }: PressableProps) => <Pressable {...props} />;

/** Bottom navigation: Machines · Stats · Past · Settings, in the theme's surface with harns's icons. */
export default function TabsLayout() {
  const t = useTheme();
  return (
    <Tabs screenOptions={{ headerShown: false, ...(t.eink ? { tabBarButton: (props) => <StillTab {...(props as PressableProps)} /> } : {}),
      tabBarStyle: { backgroundColor: t.c.surface, borderTopColor: t.eink ? t.c.border : t.c.lineSoft, height: 64 },
      tabBarActiveTintColor: t.c.foreground, tabBarInactiveTintColor: t.c.idle, tabBarLabelStyle: { fontFamily: t.font.ui, fontSize: 11.5 } }}>
      {TABS.map((tab) => (
        <Tabs.Screen key={tab.name} name={tab.name} options={{ title: tab.title, 
          // E Ink rings the tab you're on: black against #555 alone says little
          tabBarIcon: ({ color, focused }) => {
            const icon = <Icon name={tab.icon} size={20} color={String(color)} />;
            return t.eink ? <View style={{ paddingHorizontal: 14, paddingVertical: 2, borderRadius: 12, borderWidth: 1.5, borderColor: focused ? t.c.foreground : "transparent" }}>{icon}</View> : icon;
          } }} />
      ))}
    </Tabs>
  );
}
