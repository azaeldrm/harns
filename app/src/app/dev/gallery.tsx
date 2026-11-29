// The guard is written out here, not imported: Metro folds __DEV__ and EXPO_PUBLIC_* only within a file, so an
// imported flag would keep the debug screen in a release bundle (app/scripts/release-check.sh greps for it).
import { useLocalSearchParams } from "expo-router";

// Debug builds only: the require sits behind a build-time constant, so release builds drop the gallery entirely.
const Impl: React.ComponentType<{ load?: boolean }> | null = (__DEV__ || process.env.EXPO_PUBLIC_HARNS_DEV === "1") ? require("@/dev/Gallery").default : null;

export default function GalleryRoute() {
  const { load } = useLocalSearchParams<{ load?: string }>();
  return Impl ? <Impl load={load === "1"} /> : null;
}
