import { describe, expect, it } from "vitest";

import { companionListRow, projectRowFields } from "./session-list-rows.js";

describe("session list rows", () => {
  it("names a code row by repo and branch and drops every folder", () => {
    const row = companionListRow(
      { id: "s1", workspaceRoot: "/work/acme", worktreePath: "/work/acme-tree", gitBranch: "x" },
      { kind: "code", projectId: "h1", projectName: "acme" },
      {}
    );
    expect(row).toMatchObject({ kind: "code", projectName: "acme", gitBranch: "x" });
    expect(JSON.stringify(row)).not.toContain("/work");
  });

  it("keeps a chat project's folder and carries its manifest fields", () => {
    const row = companionListRow(
      { id: "s2", workspaceRoot: "/chats/atlas" },
      { kind: "chat", projectId: "atlas", projectName: "Atlas", icon: "star", pinned: true },
      { design: true }
    );
    expect(row).toMatchObject({
      workspaceRoot: "/chats/atlas",
      projectIcon: "star",
      projectPinned: true,
      projectDesign: true
    });
  });

  it("marks a design project on chat rows only", () => {
    expect(
      projectRowFields({ kind: "code", projectId: "h", projectName: "n" }, true)
    ).not.toHaveProperty("projectDesign");
  });
});
