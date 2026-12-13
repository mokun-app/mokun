import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  buildSkillOffScopeDeliverableRefusal,
  buildSkillWorkspacePolicy,
  isMokunManagedArtifactPath,
  isSkillVisualDeliverablePath,
  resolveSkillToolRefusal,
  shouldBlockSkillArtifactWrite,
  shouldBlockSkillOffScopeDeliverableWrite,
  shouldBlockSkillPackageWrite,
  suggestSkillOutputDeliverablePath
} from "./skill-workspace-policy.js";
import { makeTempDirSync } from "@mokun/core/test-support";

describe("skill-workspace-policy", () => {
  const roots = ["/home/user/.config/mokun/skills/example-deck-builder"];
  const workspaceRoot = "/data/chat-projects/my-chat";

  it("detects Mokun artifact paths", () => {
    expect(isMokunManagedArtifactPath("artifacts/mokun-chat/deck/_src.html")).toBe(true);
    expect(isMokunManagedArtifactPath("skill_output/_src_deck.html")).toBe(false);
  });

  it("detects visual deliverable extensions", () => {
    expect(isSkillVisualDeliverablePath("marketing-saas/design-demos/dark-neon.html")).toBe(true);
    expect(isSkillVisualDeliverablePath("skill_output/a.htm")).toBe(true);
    expect(isSkillVisualDeliverablePath("src/App.tsx")).toBe(false);
  });

  it("suggests skill_output basename for off-scope HTML", () => {
    expect(suggestSkillOutputDeliverablePath("marketing-saas/design-demos/dark-neon.html")).toBe(
      "skill_output/dark-neon.html"
    );
  });

  it("keeps skill_output paths and names the folder in the block message", () => {
    expect(suggestSkillOutputDeliverablePath("skill_output/_src_deck.html")).toBe(
      "skill_output/_src_deck.html"
    );
    const msg = buildSkillOffScopeDeliverableRefusal(
      "decks/_src_deck.html",
      buildSkillWorkspacePolicy(true, roots, workspaceRoot)
    ).body;
    expect(msg).toContain("skill_output/_src_deck.html");
    expect(msg).not.toMatch(/Application Support|\/Users\//);
  });

  it("blocks artifact writes when skill owns output", () => {
    const policy = buildSkillWorkspacePolicy(true, roots, workspaceRoot);
    expect(shouldBlockSkillArtifactWrite("artifacts/mokun-chat/foo/_src.html", policy)).toBe(true);
    expect(shouldBlockSkillArtifactWrite("skill_output/_src_deck.html", policy)).toBe(false);
  });

  it("blocks skill package writes when skill owns output", () => {
    const policy = buildSkillWorkspacePolicy(true, roots, workspaceRoot);
    expect(
      shouldBlockSkillPackageWrite(
        "/home/user/.config/mokun/skills/example-deck-builder/_src_teams.html",
        policy
      )
    ).toBe(true);
    expect(shouldBlockSkillPackageWrite("skill_output/_src_teams.html", policy)).toBe(false);
  });

  it("blocks new off-scope HTML while allowing skill_output and existing files", () => {
    const ws = makeTempDirSync("mokun-skill-ws-");
    try {
      const existing = path.join(ws, "app", "index.html");
      fs.mkdirSync(path.dirname(existing), { recursive: true });
      fs.writeFileSync(existing, "<html></html>");
      const policy = buildSkillWorkspacePolicy(true, roots, ws, [], ["html"]);

      expect(
        shouldBlockSkillOffScopeDeliverableWrite(
          "marketing-saas/design-demos/dark-neon.html",
          policy
        )
      ).toBe(true);
      expect(shouldBlockSkillOffScopeDeliverableWrite("skill_output/dark-neon.html", policy)).toBe(
        false
      );
      expect(shouldBlockSkillOffScopeDeliverableWrite("app/index.html", policy)).toBe(false);
      expect(shouldBlockSkillOffScopeDeliverableWrite("src/App.tsx", policy)).toBe(false);
      expect(
        buildSkillOffScopeDeliverableRefusal("marketing-saas/design-demos/dark-neon.html", policy)
          .body
      ).toContain("skill_output/dark-neon.html");

      // A skill that owns its output but declares no denied kind is never refused here.
      const neutral = buildSkillWorkspacePolicy(true, roots, ws);
      expect(
        shouldBlockSkillOffScopeDeliverableWrite("marketing-saas/design-demos/x.html", neutral)
      ).toBe(false);
    } finally {
      fs.rmSync(ws, { recursive: true, force: true });
    }
  });
});

describe("resolveSkillToolRefusal — disallowed-tools", () => {
  const policyWith = (disallowed: string[]) =>
    buildSkillWorkspacePolicy(false, [], undefined, disallowed);

  // [declared, called, blocked]
  const cases: Array<[string, string, boolean]> = [
    // Claude name → legacy → code frontdoor (the fail-open this fixes)
    ["TodoWrite", "workplan", false],
    ["TodoWrite", "update_todo_list", true],
    ["update_todo_list", "workplan", false],
    // declared frontdoor covers the legacy chat names
    ["workplan", "update_todo_list", false],
    ["workplan", "project_map", true],
    ["BashOutput", "shell_task", true],
    ["KillShell", "shell_kill", true],
    ["git_push", "git", true],
    ["git", "git_status", true],
    ["web_collect", "web_fetch", true],
    // declared names may still carry matchers or (legacy-parser) quotes
    ["Bash(git:*)", "shell_exec", true],
    ['"AskUserQuestion"', "request_user_input", true],
    // the model calling a Claude name directly
    ["AskUserQuestion", "AskUserQuestion", true],
    ["WebSearch", "WebSearch", true],
    // whole-server MCP rules
    ["mcp__github", "mcp_github_create_issue", true],
    ["mcp__github__*", "mcp_github_list_prs", true],
    ["mcp__github__create_issue", "mcp_github_create_issue", true],
    // no over-blocking of unrelated or sibling tools on chat
    ["TodoWrite", "workspace_read", false],
    ["project_map", "update_todo_list", false],
    ["git_push", "git_status", false],
    ["shell_kill", "shell_read", false],
    ["mcp__github", "mcp_gitlab_list", false],
    ["mcp__github__create_issue", "mcp_github_list_prs", false],
    ["NotebookEdit", "workspace_replace", false],
    // capability families: a Claude tool covers every Mokun tool doing that job
    ["Bash", "shell_exec", true],
    ["Bash", "shell_start", true],
    ["Bash", "shell_stdin", true],
    ["Bash", "shell_task", true],
    ["Bash", "workspace_bootstrap_stack", true],
    ["shell_exec", "shell_start", true],
    ["Write", "workspace_create", true],
    ["Write", "workspace_append", true],
    ["Write", "workspace_move", true],
    ["Write", "workspace_delete", true],
    ["Edit", "workspace_replace", true],
    ["Edit", "workspace_edit_anchored", true],
    ["Edit", "workspace_replace_symbol", true],
    ["Edit", "workspace_rename_symbol", true],
    ["Edit", "workspace_revert", true],
    ["MultiEdit", "workspace_edit_anchored", true],
    ["apply_patch", "workspace_append", true],
    // argument patterns cannot be enforced: they block the whole family
    ["Bash(rm:*)", "shell_start", true],
    ["Edit(src/**)", "workspace_create", true],
    // families stay within their capability
    ["Bash", "workspace_create", false],
    ["Bash", "workspace_read", false],
    ["Write", "shell_exec", false],
    ["Edit", "workspace_read", false],
    ["Delete", "workspace_create", false],
    ["shell_start", "shell_exec", false]
  ];

  it.each(cases)("disallowed %s vs called %s → blocked=%s", (declared, called, blocked) => {
    const refusal = resolveSkillToolRefusal(called, policyWith([declared]));
    expect(refusal?.guardId === "skill_disallowed_tool").toBe(blocked);
  });

  it("judges selector frontdoors by the call's arguments", () => {
    const policy = policyWith(["Bash"]);
    expect(resolveSkillToolRefusal("git", policy, '{"action":"status"}')).toBeNull();
    expect(
      resolveSkillToolRefusal("git", policy, '{"action":"commit","message":"m"}')
    ).not.toBeNull();
    expect(
      resolveSkillToolRefusal("shell_task", policy, { action: "read", task_id: "t" })
    ).toBeNull();
    expect(resolveSkillToolRefusal("run_analysis", policy, { code: "print(1)" })).not.toBeNull();
    expect(resolveSkillToolRefusal("create_artifact", policyWith(["Write"]), {})).not.toBeNull();
  });

  it("returns null without a policy or disallowed list", () => {
    expect(resolveSkillToolRefusal("workplan", undefined)).toBeNull();
    expect(resolveSkillToolRefusal("workplan", policyWith([]))).toBeNull();
  });
});
