import { DEV_ENABLED } from "@/dev/flags";

// Debug builds only: the require sits behind a build-time constant, so release builds drop the module entirely.
const Impl: React.ComponentType | null = DEV_ENABLED ? require("@/dev/Diagnostics").default : null;

export default function DiagnosticsRoute() {
  return Impl ? <Impl /> : null;
}
