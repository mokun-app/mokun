import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";

import { repairLines, repairStagedSystems } from "./design-pack-system-contrast.mjs";

const system = (muted) => `/* Plain */
:root { --bg: #fbfaf7; --surface: #f2efe8; --surface-warm: #e9e4d8; --fg: #1d1b16; --fg-2: #3a372f; --muted: ${muted}; --meta: #7d786a; --accent: #1f5fbf; --accent-on: #ffffff; }
`;

function stage() {
  const dest = makeTempDirSync("system-contrast-");
  for (const [id, muted] of [
    ["fine", "#5a564b"],
    ["faint", "#9a8f6a"]
  ]) {
    mkdirSync(path.join(dest, "design-systems", id), { recursive: true });
    writeFileSync(path.join(dest, "design-systems", id, "tokens.css"), system(muted));
  }
  return dest;
}

describe("repairStagedSystems", () => {
  it("repairs the stylesheets that fail, notes the change in them and leaves the others", () => {
    const dest = stage();
    const changed = repairStagedSystems(dest);
    expect(changed.map((c) => c.id)).toEqual(["faint"]);
    const read = (id) => readFileSync(path.join(dest, "design-systems", id, "tokens.css"), "utf8");
    expect(read("fine")).toBe(system("#5a564b"));
    expect(read("faint")).toMatch(
      /^\/\* Mokun: text roles adjusted at staging[^\n]*\*\/\n\/\* Plain \*\//
    );
    expect(read("faint")).not.toContain("#9a8f6a");
    expect(repairStagedSystems(dest).map((c) => c.id)).toEqual([]);
  });

  it("logs one line per system with the role, the values and the ratios", () => {
    const [line] = repairLines(repairStagedSystems(stage()));
    expect(line).toMatch(/^faint: muted #9a8f6a -> #[0-9a-f]{6} \(\d\.\d+ -> 4\.\d+ of 4\.5\)$/);
  });

  it("is a no-op for a stage without systems", () => {
    expect(repairStagedSystems(makeTempDirSync("system-contrast-empty-"))).toEqual([]);
  });
});
