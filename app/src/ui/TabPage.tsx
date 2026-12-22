import { router, useFocusEffect } from "expo-router";
import { useCallback, type ReactNode } from "react";
import { useUi } from "@/stores";
import { usePanes } from "@/ui/panes";

/**
 * A tab's page. A tablet has no tabs: there (a link, or the window grown to one's size) the page opens in its
 * pane instead.
 */
export function TabPage({ page, children }: { page: "stats" | "past" | "settings"; children: ReactNode }) {
  const panes = usePanes(), tablet = panes !== null, statsPane = Boolean(panes?.stats);
  useFocusEffect(useCallback(() => {
    if (!tablet) return;
    const ui = useUi.getState();
    if (page === "past") ui.setPast(true);
    else if (page !== "stats" || !statsPane) ui.setMiddle(page);
    router.navigate("/");
  }, [tablet, statsPane, page]));
  return tablet ? null : children;
}
