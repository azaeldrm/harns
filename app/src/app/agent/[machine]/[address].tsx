import { useLocalSearchParams } from "expo-router";
import { Placeholder } from "@/ui/Placeholder";

/** One agent: its chat, or its live terminal. */
export default function AgentScreen() {
  const { machine, address } = useLocalSearchParams<{ machine: string; address: string }>();
  return <Placeholder title={`${machine}/${address}`} />;
}
