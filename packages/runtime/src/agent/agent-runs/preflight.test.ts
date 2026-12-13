import { afterEach, describe, expect, it } from "vitest";

import { setLiveMcpServerIds } from "../../tools/mcp-tool-policy.js";

import {
  agentConfigKey,
  blockedReason,
  evaluatePreflight,
  mcpServersOf,
  type PreflightFacts
} from "./preflight.js";

const healthy: PreflightFacts = {
  model: { subject: "qwen" },
  mcpServers: [],
  mcpConnected: [],
  folders: []
};

describe("mcpServersOf", () => {
  it("reads the servers of tools and grants once, however they are spelled", () => {
    expect(
      mcpServersOf({
        tools: ["mcp_linear_list_issues", "Read"],
        grants: ["mcp__Linear__create_issue", "mcp__notion", "Bash(git status)"]
      })
    ).toEqual(["linear", "notion"]);
  });

  describe("with a connected server whose id contains an underscore", () => {
    afterEach(() => setLiveMcpServerIds([]));

    it("names the whole id, not its first segment", () => {
      setLiveMcpServerIds(["team_wiki"]);
      expect(mcpServersOf({ tools: ["mcp_team_wiki_search_pages"] })).toEqual(["team_wiki"]);
    });
  });

  it("is empty for an agent without MCP", () => {
    expect(mcpServersOf({ grants: ["Read(./docs/**)"] })).toEqual([]);
  });
});

describe("evaluatePreflight", () => {
  it("passes when every fact holds", () => {
    expect(evaluatePreflight(healthy)).toEqual([]);
  });

  it("matches servers by name ignoring case and separators", () => {
    expect(
      evaluatePreflight({ ...healthy, mcpServers: ["my-server"], mcpConnected: ["My_Server"] })
    ).toEqual([]);
  });

  it("reports each failing fact with its subject", () => {
    const problems = evaluatePreflight({
      model: { subject: "qwen", problem: "model_unreachable" },
      mcpServers: ["linear", "notion"],
      mcpConnected: ["notion"],
      folders: [
        { path: "/a", state: "missing" },
        { path: "/b", state: "unreadable" },
        { path: "/c", state: "ok" }
      ]
    });
    expect(problems).toEqual([
      { code: "model_unreachable", subject: "qwen" },
      { code: "mcp_not_connected", subject: "linear" },
      { code: "folder_missing", subject: "/a" },
      { code: "folder_unreadable", subject: "/b" }
    ]);
    expect(blockedReason(problems)).toBe(
      "model_unreachable:qwen; mcp_not_connected:linear; folder_missing:/a; folder_unreadable:/b"
    );
  });
});

describe("agentConfigKey", () => {
  it("changes with anything a start depends on and with nothing else", () => {
    const base = { prompt: "Do it", triggers: [{ kind: "schedule" }], grants: ["Read"] };
    expect(agentConfigKey(base)).toBe(agentConfigKey({ ...base }));
    expect(agentConfigKey({ ...base, grants: ["Read", "Bash(ls)"] })).not.toBe(
      agentConfigKey(base)
    );
    expect(agentConfigKey({ ...base, session: "same" })).not.toBe(agentConfigKey(base));
  });
});
