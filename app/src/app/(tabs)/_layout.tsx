import { router, Tabs } from "expo-router";
import { Pressable, View, type PressableProps } from "react-native";
import { Icon, type IconName } from "@/ui/Icon";
import { usePanes } from "@/ui/panes";
import { useTheme } from "@/ui/theme";

const TABS: { name: string; title: string; icon: IconName }[] = [
  { name: "index", title: "Machines", icon: "server" },
  { name: "stats", title: "Stats", icon: "gauge" },
  { name: "past", title: "Past", icon: "clock" },
  { name: "settings", title: "Settings", icon: "settings" },
];

/** E Ink: a tab without Android's ripple. */
const StillTab = ({ android_ripple: _ripple, ...props }: PressableProps) => <Pressable {...props} />;

const noTabBar = () => null;

/**
 * Bottom navigation: Machines · Stats · Past · Settings, in the theme's surface with harns's icons. None on a tablet,
 * whose panes lead to the same (ui/tree/SidebarFoot.tsx). Each tab's scene is the theme's background: React Navigation's
 * default is light grey, which flashed behind Settings' pages as they slid.
 */
export default function TabsLayout() {
  const t = useTheme();
  const tablet = usePanes() !== null;
  return (
    <Tabs tabBar={tablet ? noTabBar : undefined} screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: t.c.background }, ...(t.eink ? { tabBarButton: (props) => <StillTab {...(props as PressableProps)} /> } : {}),
      tabBarStyle: { backgroundColor: t.c.surface, borderTopColor: t.eink ? t.c.border : t.c.lineSoft, height: 64 },
      tabBarActiveTintColor: t.c.foreground, tabBarInactiveTintColor: t.c.idle, tabBarLabelStyle: { fontFamily: t.font.ui, fontSize: 11.5 } }}>
      {TABS.map((tab) => (
        <Tabs.Screen key={tab.name} name={tab.name}
          listeners={tab.name === "settings" ? ({ navigation }) => ({
            tabPress: (e) => {
              const state = navigation.getState();
              const route = state.routes.find((r: { name: string }) => r.name === "settings");
              const nested = route?.state;
              if (!navigation.isFocused() || !nested) return;
              if ((nested.index ?? 0) > 0) {
                e.preventDefault();
                router.dismissTo("/settings");
              } else if (nested.routes?.[0]?.name === "[section]") {
                e.preventDefault();
                router.replace("/settings");
              }
            },
          }) : undefined}
          options={{ title: tab.title, 
          // E Ink rings the tab you're on: black against #555 alone says little
          tabBarIcon: ({ color, focused }) => {
            const icon = <Icon name={tab.icon} size={20} color={String(color)} />;
            return t.eink ? <View style={{ paddingHorizontal: 14, paddingVertical: 2, borderRadius: 12, borderWidth: 1.5, borderColor: focused ? t.c.foreground : "transparent" }}>{icon}</View> : icon;
          } }} />
      ))}
    </Tabs>
  );
}
