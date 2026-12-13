import { afterEach, describe, expect, it } from "vitest";
import { bridgedMcpToolName, setLiveMcpServerIds } from "../../tools/mcp-tool-policy.js";
import { mcpLabelParts, mcpToolParts } from "./mcp-result-records.js";

const owner = {};
afterEach(() => setLiveMcpServerIds([], owner));

describe("mcpToolParts", () => {
  it("reads server and action from bridged names, whatever the id looks like", () => {
    setLiveMcpServerIds(["team_notes", "my-docs", "srv2", "wiki"], owner);
    const table: Array<[string, string, string[]]> = [
      ["mcp_team_notes_list-pages", "Team notes", ["list", "pages"]],
      ["mcp_team_notes_team_notes_search", "Team notes", ["search"]],
      ["mcp_my-docs_getPage", "My docs", ["get", "page"]],
      ["mcp_srv2_run_1517", "Srv2", ["run"]],
      ["mcp_wiki_wiki", "Wiki", ["wiki"]],
      ["mcp_wiki_____", "Wiki", []],
      [bridgedMcpToolName("wiki", "список"), "Wiki", []]
    ];
    for (const [name, server, words] of table) {
      const parts = mcpToolParts(name);
      expect([name, parts?.server, parts?.words]).toEqual([name, server, words]);
    }
  });

  it("is null for a name that is not bridged", () => {
    expect(mcpToolParts("workspace_read")).toBeNull();
  });

  it("labels a raw tool name next to its server id", () => {
    expect(mcpLabelParts("linear", "list_issues")).toMatchObject({
      server: "Linear",
      words: ["list", "issues"]
    });
  });

  it("keeps a one-word id that carries its own capitals as the server name", () => {
    expect(mcpLabelParts("GitHub", "list_issues")).toMatchObject({
      server: "GitHub",
      words: ["list", "issues"]
    });
    expect(mcpLabelParts("team_notes", "list_pages").server).toBe("Team notes");
  });
});
