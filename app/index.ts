import "expo-router/entry";
import { startBridge } from "./src/services/bridge";

// beside the router and not in its root layout: a call from Hoxus may start harns without a screen
startBridge();
