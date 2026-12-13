import { describe, expect, it } from "vitest";

import {
  partitionToolSnapshotMisses,
  protectOfferedToolsPastCap
} from "./offered-surface-fidelity.js";

describe("offered-surface-fidelity", () => {
  it("partitions known surface misses from true unknown names", () => {
    const capability = new Set(["workspace_replace", "workspace_read", "web_search"]);
    const part = partitionToolSnapshotMisses(
      ["workspace_replace", "workspace_replace", "fabricate_tool", "workspace_read"],
      (name) => name === "workspace_read",
      capability
    );
    expect(part.knownMisses).toEqual(["workspace_replace"]);
    expect(part.unknownMisses).toEqual(["fabricate_tool"]);
  });

  it("treats empty / in-snapshot names as neither miss", () => {
    const part = partitionToolSnapshotMisses(
      ["", "workspace_read"],
      (name) => name === "workspace_read",
      new Set(["workspace_read"])
    );
    expect(part.knownMisses).toEqual([]);
    expect(part.unknownMisses).toEqual([]);
  });

  it("re-admits protected tools past the freeze slice without resurrecting absent ones", () => {
    const candidates = [
      { name: "a" },
      { name: "b" },
      { name: "workspace_replace" },
      { name: "verify_x" }
    ];
    const frozen = candidates.slice(0, 2);
    const protect = new Set(["workspace_replace", "verify_x", "ghost_mcp"]);
    const offered = protectOfferedToolsPastCap(frozen, candidates, protect);
    expect(offered.map((t) => t.name)).toEqual(["a", "b", "workspace_replace", "verify_x"]);
    expect(offered.map((t) => t.name)).not.toContain("ghost_mcp");
  });
});
