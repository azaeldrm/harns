import { Stack } from "expo-router";
import { stackOptions } from "@/ui/still";
import { useTheme } from "@/ui/theme";

export const unstable_settings = { anchor: "index" };

/** Phone Settings stack: the section list and the open section page. */
export default function SettingsLayout() {
  const t = useTheme();
  return <Stack screenOptions={stackOptions(t.eink, t.c.background)} />;
}
