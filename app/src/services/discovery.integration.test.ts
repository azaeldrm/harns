import { execFileSync } from "child_process";
import { discover } from "./discovery";

const maybe = process.env.HC_TEST_HOST ? describe : describe.skip;

maybe("discovery on a real machine", () => {
  it("lists this machine's tailnet peers, not itself", () => {
    const status = execFileSync("tailscale", ["status", "--json"]).toString();
    const found = discover(status, "", [process.env.HC_TEST_HOST!]);
    expect(found.length).toBeGreaterThan(0);
    expect(found.map((f) => f.name)).not.toContain(process.env.HC_TEST_HOST);
  });
});
