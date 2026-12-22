import { router } from "expo-router";
import { Dimensions } from "react-native";
import { useUi } from "@/stores";
import { isTablet } from "@/ui/useLandscape";

/**
 * Shows an agent: on a phone its own screen, pushed or in place of the one in front; on a tablet the Machines tab's chat
 * pane, closing whatever is over it.
 */
export function openAgent(machine: string, address: string, how: "push" | "replace" = "push"): void {
  const { width, height } = Dimensions.get("window");
  if (!isTablet(width, height)) return router[how]({ pathname: "/agent/[machine]/[address]", params: { machine, address } });
  useUi.getState().show(`${machine}/${address}`);
  router.dismissTo("/"); // what is over the tabs goes, whichever tab is under it
  router.navigate("/"); // then that tab gives way to Machines
}
