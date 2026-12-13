import { describe, expect, it } from "vitest";

import { navigationToolMention } from "../../tool-selectors.js";
import { meaningSearchCallShape } from "./workspace-discovery-tool-handlers.js";

describe("empty exact-word search names the offered meaning search", () => {
  it("names the navigate frontdoor call shape on the code wire", () => {
    const mention = navigationToolMention("knowledge", {
      registryToolNames: ["workspace_search", "workspace_navigate"]
    });
    expect(meaningSearchCallShape(mention)).toBe(
      'workspace_navigate {"mode": "knowledge", "query": …}'
    );
  });

  it("names the chat tool where it is offered", () => {
    const mention = navigationToolMention("knowledge", {
      registryToolNames: ["workspace_search", "search_project_knowledge"]
    });
    expect(meaningSearchCallShape(mention)).toBe('search_project_knowledge {"query": …}');
  });
});
