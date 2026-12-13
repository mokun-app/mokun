import { describe, expect, it } from "vitest";

import type { ProviderMessage } from "../../provider/openai-compatible-gateway.js";
import { historyIncludesWebResearchExecution } from "./web-research-policy.js";

function historyWithTool(name: string): ProviderMessage[] {
  return [
    { role: "user", content: "recherchiere das" },
    {
      role: "assistant",
      content: "",
      tool_calls: [
        {
          id: "call-1",
          type: "function",
          function: { name, arguments: "{}" }
        }
      ]
    },
    {
      role: "tool",
      tool_call_id: "call-1",
      content: "Sources:\n[S1] Example — https://example.com"
    }
  ];
}

describe("historyIncludesWebResearchExecution", () => {
  it("recognizes web_search / web_fetch / web_collect", () => {
    for (const name of ["web_search", "web_fetch", "web_collect", "web_scrape", "web_monitor"]) {
      expect(historyIncludesWebResearchExecution(historyWithTool(name)), name).toBe(true);
    }
  });

  it("recognizes deep_research", () => {
    expect(historyIncludesWebResearchExecution(historyWithTool("deep_research"))).toBe(true);
  });

  it("resets evidence at the next user message", () => {
    const history: ProviderMessage[] = [
      ...historyWithTool("deep_research"),
      { role: "user", content: "was sind schlecht bewertete restaurants?" }
    ];
    expect(historyIncludesWebResearchExecution(history)).toBe(false);
  });

  it("counts deep_research on the current user turn even after prior research", () => {
    const history: ProviderMessage[] = [
      ...historyWithTool("deep_research"),
      { role: "user", content: "was sind schlecht bewertete restaurants?" },
      ...historyWithTool("deep_research").slice(1) // assistant + tool only
    ];
    expect(historyIncludesWebResearchExecution(history)).toBe(true);
  });
});
