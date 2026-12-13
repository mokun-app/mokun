import { describe, expect, it } from "vitest";

import { grantLabel, grantLabels, toolNameLabel } from "./grant-label.js";

describe("grantLabel", () => {
  it("words an MCP tool rule through the tool-label owner", () => {
    expect(grantLabel("mcp__linear__list_issues")).toBe("Linear: List issues");
  });

  it("names the server for a server-wide rule", () => {
    expect(grantLabel("mcp__my-server")).toBe("My server");
  });

  it("describes a command rule with its command, and never shows the raw tool name", () => {
    const label = grantLabel("Bash(git status)");
    expect(label).toContain("git status");
    expect(label).not.toContain("Bash(");
  });

  it("labels a Claude tool name and keeps unreadable rules as text", () => {
    expect(grantLabel("Read")).not.toBe("Read");
    expect(grantLabel("not a rule!")).toBe("not a rule!");
  });
});

describe("grantLabels / toolNameLabel", () => {
  it("pairs each rule with its label", () => {
    expect(grantLabels(["mcp__linear__list_issues"])).toEqual([
      { rule: "mcp__linear__list_issues", label: "Linear: List issues" }
    ]);
  });

  it("labels a tool name and a shell command", () => {
    expect(toolNameLabel("mcp_linear_list_issues")).toBe("Linear: List issues");
    expect(toolNameLabel("workspace_pwd")).not.toBe("workspace_pwd");
  });
});
