import { useCallback, useRef, useState } from "react";
import { useTheme } from "@/ui/theme";

/** How far a list's content fades at an edge with more past it, and the steps the fade grows in, in dp. */
const FADE = 32, STEP = 4;

export type Edges = { start: number; end: number };
const NONE: Edges = { start: 0, end: 0 };

/** Each edge's fade: none at that end of the list, growing with what's hidden past it up to FADE. */
export function edgesFor(y: number, content: number, viewport: number): Edges {
  const max = Math.max(0, content - viewport), at = Math.min(max, Math.max(0, y));
  const fade = (hidden: number) => (hidden > 1 ? Math.min(FADE, Math.ceil(hidden / STEP) * STEP) : 0);
  return { start: fade(at), end: fade(max - at) };
}

/**
 * Fades a list's own content out at the edges with more past them: `edges` is its `fadingEdgeLength`, which Android
 * draws by making the pixels transparent, and `moved` takes its offset and sizes as they change. React Native fades both
 * edges all the time, so this says which. None under E Ink, which has no greys to fade through.
 */
export function useEdgeFade(on = true): { edges: Edges | undefined; moved(at: Partial<{ y: number; content: number; viewport: number }>): void } {
  const { eink } = useTheme();
  const [edges, setEdges] = useState(NONE);
  const at = useRef({ y: 0, content: 0, viewport: 0 });
  const moved = useCallback((now: Partial<{ y: number; content: number; viewport: number }>) => {
    const { y, content, viewport } = Object.assign(at.current, now);
    const next = edgesFor(y, content, viewport);
    setEdges((was) => (was.start === next.start && was.end === next.end ? was : next));
  }, []);
  return { edges: on && !eink ? edges : undefined, moved };
}
