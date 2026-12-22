import { useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback } from "react";
import { openAgent } from "@/services/open-agent";
import { AgentScreen } from "@/ui/screens/AgentScreen";
import { usePanes } from "@/ui/panes";

export default function Agent() {
  return usePanes() ? <ToPane /> : <AgentScreen />;
}

/** On a tablet (a link, a notification, or the window grown to one's size) the agent opens in the chat pane instead. */
function ToPane() {
  const { machine, address } = useLocalSearchParams<{ machine: string; address: string }>();
  useFocusEffect(useCallback(() => openAgent(machine, address), [machine, address]));
  return null;
}
