import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback } from "react";
import { useUi } from "@/stores";
import { usePanes } from "@/ui/panes";
import { MachineCardSheet } from "@/ui/screens/MachineCardSheet";
import { SheetFrame } from "@/ui/still";

export default function MachineCard() {
  return usePanes() ? <ToPane /> : <SheetFrame><MachineCardSheet /></SheetFrame>;
}

/** On a tablet (a link, or the window grown to one's size) the machine card opens as a middle-pane panel instead. */
function ToPane() {
  const { machine } = useLocalSearchParams<{ machine: string }>();
  useFocusEffect(useCallback(() => {
    if (machine) useUi.getState().setPanel({ kind: "machine", machine });
    router.dismissTo("/");
    router.navigate("/");
  }, [machine]));
  return null;
}
