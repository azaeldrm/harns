import "expo-router/entry";
import { startBridge } from "./src/services/bridge";
import { answerDumps } from "./src/services/state-dump";

// beside the router and not in its root layout: a call from Hoxus may start harns without a screen
startBridge();
answerDumps();
