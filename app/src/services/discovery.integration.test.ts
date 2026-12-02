import { execFileSync } from "child_process";
import { discover } from "./discovery";

const maybe = process.env.HC_TEST_HOST ? describe : describe.skip;

maybe("discovery on a real machine", () => {
  it("lists this machine's homelab-* tailnet peers", () => {
    const status = execFileSync("tailscale", ["status", "--json"]).toString();
    const found = discover(status, "", [process.env.HC_TEST_HOST!]);
    expect(found.map((f) => f.name)).toContain("homelab");
    expect(found.map((f) => f.name)).not.toContain(process.env.HC_TEST_HOST);
  });
});
