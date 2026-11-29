import { useLocalSearchParams } from "expo-router";
import { DEV_ENABLED } from "@/dev/flags";

// Debug builds only: the require sits behind a build-time constant, so release builds drop the gallery entirely.
const Impl: React.ComponentType<{ load?: boolean }> | null = DEV_ENABLED ? require("@/dev/Gallery").default : null;

export default function GalleryRoute() {
  const { load } = useLocalSearchParams<{ load?: string }>();
  return Impl ? <Impl load={load === "1"} /> : null;
}
