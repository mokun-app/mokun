import { describe, expect, it } from "vitest";

import { resolveDiscoveryCorePins } from "./discovery-surface-policy.js";

describe("resolveDiscoveryCorePins", () => {
  it("returns only tools that exist in the available set", () => {
    expect(
      resolveDiscoveryCorePins(["workspace_read", "search_project_knowledge", "workspace_ls"])
    ).toEqual(["search_project_knowledge"]);
    expect(
      resolveDiscoveryCorePins([
        "search_project_knowledge",
        "workspace_search_structural",
        "workspace_read"
      ])
    ).toEqual(["search_project_knowledge", "workspace_search_structural"]);
  });
});
