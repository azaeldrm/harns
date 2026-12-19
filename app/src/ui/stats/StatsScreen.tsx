import { useFocusEffect } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { STATS_PARTS, partOn, tokenFigures } from "@harns/core/model/stats-parts.js";
import { background } from "@/services/background";
import { refreshUsage } from "@/services/usage-controller";
import { useSettings } from "@/stores";
import type { StatsPartId } from "@/stores/settings";
import { useUsage } from "@/stores/usage";
import { Icon } from "@/ui/Icon";
import { Text } from "@/ui/Text";
import { useTopInset } from "@/ui/insets";
import { Busy, ScrollView } from "@/ui/still";
import { useTheme } from "@/ui/theme";
import { ActivityPart, ContainersPart, LimitsPart, MachinesPart, ModelsPart, TodayPart, WeekPart } from "./StatsParts";

/**
 * The Stats tab: a scrolling stack of the parts enabled in Settings → Stats, drawn from core's view models with live
 * machine and container readings while the tab is focused.
 */
export function StatsScreen() {
  const t = useTheme();
  const top = useTopInset();
  const statsParts = useSettings((s) => s.statsParts);
  const byMachine = useUsage((s) => s.byMachine);
  const at = useUsage((s) => s.at);
  const errors = useUsage((s) => s.errors);
  const [active, setActive] = useState(false);

  useFocusEffect(
    useCallback(() => {
      setActive(true);
      const last = useUsage.getState().at;
      if (!last || Date.now() - last > 60_000) background(refreshUsage());
      return () => setActive(false);
    }, []),
  );

  const figuresRef = useRef<unknown>(null);
  const figures = (figuresRef.current = tokenFigures(figuresRef.current, byMachine, byMachine));

  const enabled = STATS_PARTS.filter((part) => partOn(part, statsParts[part.id as StatsPartId]));
  const failed = Object.keys(errors).length;

  return (
    <View style={[styles.screen, { backgroundColor: t.c.background, paddingTop: top }]} accessibilityLabel="Stats">
      <View style={styles.bar}>
        <Text accessibilityRole="header" style={[styles.heading, { color: t.c.foreground }]}>
          Stats
        </Text>
        <Pressable
          onPress={() => background(refreshUsage())}
          accessibilityRole="button"
          accessibilityLabel="Refresh stats"
          style={styles.refreshBtn}
        >
          <Icon name="restart" size={20} color={t.c.muted} />
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={styles.content} accessibilityLabel="Stats parts">
        {enabled.length === 0 ? (
          <Text style={[styles.empty, { color: t.c.dim }]}>
            Nothing chosen to show. Pick parts in Settings → Stats.
          </Text>
        ) : (
          enabled.map((part) => {
            switch (part.id as StatsPartId) {
              case "today":
                return <TodayPart key="today" figures={figures} />;
              case "limits":
                return <LimitsPart key="limits" />;
              case "activity":
                return <ActivityPart key="activity" />;
              case "models":
                return <ModelsPart key="models" figures={figures} />;
              case "machines":
                return <MachinesPart key="machines" active={active} />;
              case "containers":
                return <ContainersPart key="containers" active={active} />;
              case "week":
                return <WeekPart key="week" figures={figures} />;
            }
          })
        )}
        {failed > 0 ? (
          <Text style={[styles.footnote, { color: t.c.dim }]}>
            Showing the last reading for {failed} machine{failed === 1 ? "" : "s"} that didn't answer.
          </Text>
        ) : null}
        {!at ? (
          <View style={styles.busy}>
            <Busy color={t.c.idle} />
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  bar: { height: 56, flexDirection: "row", alignItems: "center", paddingLeft: 18, paddingRight: 8 },
  heading: { fontSize: 20, fontWeight: "600", flex: 1 },
  refreshBtn: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  content: { paddingHorizontal: 18, paddingTop: 8, paddingBottom: 32, gap: 28 },
  empty: { fontSize: 14, paddingTop: 8 },
  footnote: { fontSize: 12 },
  busy: { alignItems: "center", paddingVertical: 8 },
});
