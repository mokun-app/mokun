import { describe, expect, it } from "vitest";

import { partitionToolSnapshotMisses } from "./offered-surface-fidelity.js";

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
});
