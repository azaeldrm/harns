import { SvgXml } from "react-native-svg";
import { ICONS, type IconName } from "./icons.generated";
import { useTheme } from "./theme";

/** One harns icon (24 px grid, Lucide-style), coloured through currentColor; muted by default. */
export function Icon({ name, size = 18, color, strokeWidth }: { name: IconName; size?: number; color?: string; strokeWidth?: number }) {
  const t = useTheme();
  const xml = strokeWidth !== undefined ? ICONS[name].replace(/stroke-width="[^"]*"/g, `stroke-width="${strokeWidth}"`) : ICONS[name];
  return <SvgXml xml={xml} width={size} height={size} color={color ?? t.c.idle} accessibilityLabel={`icon ${name}`} />;
}
export type { IconName };
