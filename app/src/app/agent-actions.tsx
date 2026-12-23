import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback } from "react";
import { useUi } from "@/stores";
import { usePanes } from "@/ui/panes";
import { AgentActionsSheet } from "@/ui/screens/AgentActionsSheet";
import { SheetFrame } from "@/ui/still";

export default function AgentActions() {
  return usePanes() ? <ToPane /> : <SheetFrame><AgentActionsSheet /></SheetFrame>;
}

/** On a tablet (a link, or the window grown to one's size) agent actions open as a middle-pane panel instead. */
function ToPane() {
  const { machine, address } = useLocalSearchParams<{ machine: string; address: string }>();
  useFocusEffect(useCallback(() => {
    if (machine && address) useUi.getState().setPanel({ kind: "agent", machine, address });
    router.dismissTo("/");
    router.navigate("/");
  }, [machine, address]));
  return null;
}
