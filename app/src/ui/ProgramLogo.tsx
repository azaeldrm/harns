import { SvgXml } from "react-native-svg";
import { useTheme } from "./theme";

export type Program = "claude-code" | "codex" | "pi" | "opencode" | "hermes" | "cursor";

const PI = (a: string, b: string, c: string) =>
  `<svg viewBox="0 0 4 4" shape-rendering="crispEdges"><rect x="0" y="0" width="3" height="1" fill="${a}"/><rect x="2" y="1" width="1" height="1" fill="${a}"/><rect x="0" y="1" width="1" height="3" fill="${b}"/><rect x="1" y="2" width="1" height="1" fill="${b}"/><rect x="3" y="2" width="1" height="2" fill="${c}"/></svg>`;

/** Each program's logo; tinted (currentColor) in Monochrome and harns, its own colours in Lively. */
const LOGOS: Record<Exclude<Program, "pi">, string> = {
  "claude-code": `<svg viewBox="0 0 16 12" shape-rendering="crispEdges"><path fill="currentColor" fill-rule="evenodd" d="M2 1h12v7H2zM0 4h2v2H0zM14 4h2v2h-2zM3 8h1v3H3zM5 8h1v3H5zM10 8h1v3h-1zM12 8h1v3h-1zM5 3v2h1V3zM10 3v2h1V3z"/></svg>`,
  codex: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="currentColor" d="M22.282 9.821a6 6 0 0 0-.516-4.91a6.05 6.05 0 0 0-6.51-2.9A6.065 6.065 0 0 0 4.981 4.18a6 6 0 0 0-3.998 2.9a6.05 6.05 0 0 0 .743 7.097a5.98 5.98 0 0 0 .51 4.911a6.05 6.05 0 0 0 6.515 2.9A6 6 0 0 0 13.26 24a6.06 6.06 0 0 0 5.772-4.206a6 6 0 0 0 3.997-2.9a6.06 6.06 0 0 0-.747-7.073M13.26 22.43a4.48 4.48 0 0 1-2.876-1.04l.141-.081l4.779-2.758a.8.8 0 0 0 .392-.681v-6.737l2.02 1.168a.07.07 0 0 1 .038.052v5.583a4.504 4.504 0 0 1-4.494 4.494M3.6 18.304a4.47 4.47 0 0 1-.535-3.014l.142.085l4.783 2.759a.77.77 0 0 0 .78 0l5.843-3.369v2.332a.08.08 0 0 1-.033.062L9.74 19.95a4.5 4.5 0 0 1-6.14-1.646M2.34 7.896a4.5 4.5 0 0 1 2.366-1.973V11.6a.77.77 0 0 0 .388.677l5.815 3.354l-2.02 1.168a.08.08 0 0 1-.071 0l-4.83-2.786A4.504 4.504 0 0 1 2.34 7.872zm16.597 3.855l-5.833-3.387L15.119 7.2a.08.08 0 0 1 .071 0l4.83 2.791a4.494 4.494 0 0 1-.676 8.105v-5.678a.79.79 0 0 0-.407-.667m2.01-3.023l-.141-.085l-4.774-2.782a.78.78 0 0 0-.785 0L9.409 9.23V6.897a.07.07 0 0 1 .028-.061l4.83-2.787a4.5 4.5 0 0 1 6.68 4.66zM8.307 12.863l-2.02-1.164a.08.08 0 0 1-.038-.057V6.075a4.5 4.5 0 0 1 7.376-3.454l-.142.081L8.704 5.46a.8.8 0 0 0-.393.681zm1.097-2.365l2.602-1.5l2.607 1.5v2.999l-2.597 1.5l-2.607-1.5z"/></svg>`,
  hermes: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M8 20v-2a4 4 0 0 1 8 0v2"/><path d="M7 11a5 5 0 0 1 10 0v1H7z"/><path d="M17 9c2-.5 3.5-2 4-4-2 0-3.5.8-4.6 2"/><path d="M10 15h4"/></svg>`,
  opencode: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="6" y="4" width="12" height="16"/><rect x="9" y="9" width="6" height="7" fill="currentColor"/></svg>`,
  cursor: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M12 2 21 7v10l-9 5-9-5V7z"/><path d="M3 7l9 5 9-5M12 12v10"/></svg>`,
};

const LIVELY: Partial<Record<Program, string>> = { "claude-code": "#d97757", codex: "#8b9cf7", hermes: "#c9a6f0", opencode: "#6cc4a1" };

export function programLogoXml(p: Program, tint: string, ownColours: boolean): { xml: string; color: string } {
  if (p === "pi") return { xml: ownColours ? PI("rgb(228 138 122)", "rgb(79 142 179)", "rgb(234 182 93)") : PI(tint, tint, tint), color: tint };
  return { xml: LOGOS[p], color: ownColours ? (LIVELY[p] ?? tint) : tint };
}

/** A program's logo at `size`, in the row's colour unless the theme shows programs in their own colours. */
export function ProgramLogo({ program, size = 16, color }: { program: Program; size?: number; color?: string }) {
  const t = useTheme();
  const { xml, color: c } = programLogoXml(program, color ?? t.c.idle, !t.tintPrograms);
  return <SvgXml xml={xml} width={size} height={size} color={c} accessibilityLabel={`logo ${program}`} />;
}
