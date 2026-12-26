import { router, useFocusEffect } from "expo-router";
import { useCallback } from "react";
import { useUi } from "@/stores";
import { usePanes } from "@/ui/panes";
import { KeyBarSheet } from "@/ui/screens/KeyBarSheet";
import { SheetFrame } from "@/ui/still";

export default function TerminalKeys() {
  return usePanes() ? <ToPane /> : <SheetFrame><KeyBarSheet /></SheetFrame>;
}

/** On a tablet (a link, or the window grown to one's size) the key bar editor opens as a middle-pane panel instead. */
function ToPane() {
  useFocusEffect(useCallback(() => {
    useUi.getState().setPanel({ kind: "terminal-keys" });
    router.dismissTo("/");
    router.navigate("/");
  }, []));
  return null;
}
