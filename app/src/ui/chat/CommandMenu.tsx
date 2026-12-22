import { useEffect, useRef, useState, type ComponentRef } from "react";
import { Pressable, type ScrollView as RNScrollView, StyleSheet, View } from "react-native";
import { MENU_FRESH_MS, builtinItems, readMenu, type MenuItem } from "@/services/commands";
import { HARNESSES } from "@/services/send";
import { GUTTER } from "@/ui/Composer";
import { Text } from "@/ui/Text";
import { useTheme } from "@/ui/theme";
import { FLAT, ScrollView } from "@/ui/still";
import type { HcConn as Conn } from "@/services/hc";
import { background } from "@/services/background";

/** Rows shown before the list scrolls. */
export const MENU_ROWS = 6;
const ROW = 48;

const lists = new Map<string, { items: MenuItem[]; at: number; path?: string }>();

/**
 * A session's skills and commands, its harness's own at once and the machine's (personal, project, plugin) once read:
 * on opening the session, when its log is found, and again while the menu is up if the list is older than
 * MENU_FRESH_MS.
 */
export function useMenuItems(key: string, conn: Conn | undefined, program: string | null, pid: number | undefined, cwd: string | undefined, path: string | undefined, open: boolean): MenuItem[] {
  const [items, setItems] = useState<MenuItem[]>(() => lists.get(key)?.items ?? builtinItems(program));
  useEffect(() => {
    const have = lists.get(key);
    if (have) setItems(have.items);
    if (!conn || !program || !pid || !HARNESSES[program]) return;
    if (have && have.path === path && (!open || Date.now() - have.at < MENU_FRESH_MS)) return;
    let live = true;
    // marked read now, so typing more doesn't ask again while this read is under way
    lists.set(key, { items: have?.items ?? builtinItems(program), at: Date.now(), path });
    background(readMenu(conn, { program, pid, cwd }, path).then((read) => {
      if (!read) return;
      lists.set(key, { items: read, at: Date.now(), path });
      if (live) setItems(read);
    }));
    return () => { live = false; };
  }, [key, conn, program, pid, cwd, path, open]);
  return items;
}

/** "3 skills · 12 commands", leaving out a kind with none. */
export function countOf(items: MenuItem[]): string {
  const say = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
  const skills = items.filter((i) => i.kind === "skill").length, commands = items.length - skills;
  return [skills && say(skills, "skill"), commands && say(commands, "command")].filter(Boolean).join(" · ");
}

/**
 * The skills and commands matching what's being typed (`/`, or the harness's own `$` or `@`), above the reply box, as
 * the agent's terminal offers them and as the desktop's chat lists them. A tap picks one, for the box; typing
 * past it (a space) closes the list. `menu` is core's menuFor. `row`: the one a hardware keyboard's arrows are on, kept in sight.
 */
export function CommandMenu({ menu, onPick, gutter = GUTTER, row }: { menu: { items: MenuItem[] }; onPick: (item: MenuItem) => void; gutter?: number; row?: number }) {
  const t = useTheme();
  const list = useRef<ComponentRef<typeof RNScrollView>>(null);
  useEffect(() => { if (row !== undefined) list.current?.scrollTo({ y: Math.max(0, (row - Math.floor(MENU_ROWS / 2)) * ROW), animated: false }); }, [row]);
  return (
    <View testID="command-menu" accessibilityLabel="Skills and commands" style={[styles.menu, { left: gutter, right: gutter, backgroundColor: t.c.surface, borderColor: t.c.border }, t.eink && FLAT]}>
      <ScrollView ref={list} keyboardShouldPersistTaps="always" style={{ maxHeight: ROW * MENU_ROWS }} nestedScrollEnabled>
        {menu.items.map((it, i) => (
          <Pressable key={it.text} onPress={() => onPick(it)} accessibilityRole="button" accessibilityLabel={it.text} accessibilityHint={it.description} accessibilityState={{ selected: i === row }}
            style={({ pressed }) => [styles.row, i === row && (t.eink ? { borderWidth: 1, borderColor: t.c.foreground } : { backgroundColor: t.c.selected }), pressed && !t.eink && { backgroundColor: t.c.selected }]}>
            <Text numberOfLines={1} style={{ flexShrink: 0, maxWidth: "55%", color: t.c.foreground, fontSize: 14, fontFamily: t.font.mono }}>{it.text}</Text>
            <Text numberOfLines={1} style={{ flex: 1, color: t.c.idle, fontSize: 12.5 }}>{it.description}</Text>
            {it.source === "project" ? <Text style={{ color: t.c.dim, fontSize: 11 }}>project</Text> : null}
          </Pressable>
        ))}
      </ScrollView>
      <Text style={[styles.foot, { color: t.c.dim }]}>{countOf(menu.items)}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  // over the conversation's bottom edge, just above the reply box, inset as the box is
  menu: { position: "absolute", bottom: 6, borderRadius: 16, borderWidth: 1, paddingTop: 4, elevation: 8 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, height: ROW, paddingHorizontal: 14, borderRadius: 12, marginHorizontal: 4 },
  foot: { fontSize: 11, paddingHorizontal: 18, paddingTop: 4, paddingBottom: 8 },
});
