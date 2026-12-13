import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { decideMcpAppOpenLink } from "./mcp-app-host.js";

interface Fixture {
  cases: { url: string; activated: boolean; expect: string }[];
}

describe("decideMcpAppOpenLink", () => {
  it("agrees with the shared fixture the Mac client reads too", () => {
    const fixture = JSON.parse(
      readFileSync(
        new URL("../../../../../contracts/mcp-app-open-link.json", import.meta.url),
        "utf8"
      )
    ) as Fixture;
    expect(fixture.cases.length).toBeGreaterThan(20);
    for (const { url, activated, expect: want } of fixture.cases) {
      expect(decideMcpAppOpenLink(url, activated), `${url} activated=${activated}`).toBe(want);
    }
  });
});
