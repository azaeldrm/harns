// The guard is written out here, not imported: Metro folds __DEV__ and EXPO_PUBLIC_* only within a file, so an
// imported flag would keep the debug screen in a release bundle (app/scripts/release-check.sh greps for it).

// Debug builds only: the require sits behind a build-time constant, so release builds drop the module entirely.
const Impl: React.ComponentType | null = (__DEV__ || process.env.EXPO_PUBLIC_HARNS_DEV === "1") ? require("@/dev/Diagnostics").default : null;

export default function DiagnosticsRoute() {
  return Impl ? <Impl /> : null;
}
