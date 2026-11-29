import { SvgXml } from "react-native-svg";
import { ICONS, type IconName } from "./icons.generated";
import { useTheme } from "./theme";

/** One harns icon (24 px grid, Lucide-style), coloured through currentColor; muted by default. */
export function Icon({ name, size = 18, color }: { name: IconName; size?: number; color?: string }) {
  const t = useTheme();
  return <SvgXml xml={ICONS[name]} width={size} height={size} color={color ?? t.c.idle} accessibilityLabel={`icon ${name}`} />;
}
export type { IconName };
