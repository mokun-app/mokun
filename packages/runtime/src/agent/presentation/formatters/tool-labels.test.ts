import { afterEach, describe, expect, it } from "vitest";
import { setLiveMcpServerIds } from "../../../tools/mcp-tool-policy.js";
import { formatToolLabel } from "./tool-labels.js";

const owner = {};
afterEach(() => setLiveMcpServerIds([], owner));

describe("formatToolLabel on untrusted arguments", () => {
  it("never throws on a non-string goal, prompt, description or task id", () => {
    for (const bad of [42, { nested: true }, ["x"], true, null]) {
      expect(() =>
        formatToolLabel({ toolName: "spawn_subagent", args: { goal: bad, prompt: bad } })
      ).not.toThrow();
      expect(() =>
        formatToolLabel({ toolName: "spawn_subagent", args: { description: bad, goal: bad } })
      ).not.toThrow();
      expect(() =>
        formatToolLabel({ toolName: "shell_wait", args: { task_id: bad } })
      ).not.toThrow();
    }
    expect(formatToolLabel({ toolName: "spawn_subagent", args: { goal: 42 } })).toBe(
      formatToolLabel({ toolName: "spawn_subagent", args: {} })
    );
  });

  it("falls back from a blank description to the prompt", () => {
    const label = formatToolLabel({
      toolName: "spawn_subagent",
      args: { description: "  ", prompt: "Survey the parser" }
    });
    expect(label).toContain("Survey the parser");
  });
});

describe("bridged MCP tool labels", () => {
  it("names the server by its registered id, not the first underscore", () => {
    setLiveMcpServerIds(["team_notes"], owner);
    expect(formatToolLabel({ toolName: "mcp_team_notes_list-pages" })).toBe(
      "Team notes: List pages"
    );
  });

  it("labels an integration call by the registered id with an underscore", () => {
    expect(
      formatToolLabel({ toolName: "call_mcp_tool", args: { name: "team_notes/list-pages" } })
    ).toBe("Team notes: List pages");
  });
});
