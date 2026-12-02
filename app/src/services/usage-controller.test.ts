import { useMachines } from "@/stores";
import { useUsage } from "@/stores/usage";
import { links } from "./links";
import { refreshUsage } from "./usage-controller";

jest.mock("@/storage/db", () => {
  const { nodeDriver } = require("@/testing/node-sqlite");
  const { MIGRATIONS } = require("@/storage/schema");
  const db = nodeDriver();
  for (const m of MIGRATIONS) db.execSync(m);
  return { database: () => db };
});

const slots = { claude: { "1764400000": [10, 0] as [number, number] } };

describe("usage controller", () => {
  it("a machine that fails keeps its last reading, and the failure is noted", async () => {
    useMachines.getState().add({ id: "mx", name: "homelab-media", user: "a", hostKey: { alg: "ssh-ed25519", key: "K", sha256: "s" } } as never);
    useMachines.getState().setState("mx", "connected");
    useUsage.getState().set({ byMachine: { mx: slots } });
    jest.spyOn(links, "service").mockReturnValue({ conn: { call: jest.fn(async () => { throw new Error("timed out"); }) } } as never);
    await refreshUsage();
    expect(useUsage.getState().byMachine.mx).toEqual(slots);
    expect(useUsage.getState().errors.mx).toBe("timed out");
    expect(useUsage.getState().at).not.toBeNull();
  });
});
