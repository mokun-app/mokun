import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import { describe, expect, it, vi } from "vitest";
import { PermissionPolicyEngine } from "@mokun/runtime";
import { makeTempDir } from "@mokun/core/test-support";

/** A fresh module graph holds no rule in memory, like a restarted runtime. */
async function startRuntime() {
  vi.resetModules();
  return await import("./permission-settings-wiring.js");
}

const PROJECT_FILE = path.join(".mokun", "permissions.json");
const CLAUDE_FILE = path.join(".claude", "settings.json");

function put(root: string, relative: string, permissions: Record<string, string[]>): void {
  const file = path.join(root, relative);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ permissions }), "utf8");
}

async function project(configDir?: string) {
  return {
    configDir: configDir ?? (await makeTempDir("mokun-perm-restart-config-")),
    workspaceRoot: await makeTempDir("mokun-perm-restart-ws-"),
    permissionPolicy: new PermissionPolicyEngine([])
  };
}

type Ctx = Awaited<ReturnType<typeof project>>;

async function rulesAfterStart(ctx: Ctx): Promise<string[]> {
  const wiring = await startRuntime();
  return wiring.permissionRulesIpcDeps(ctx).getPermissionRules!().rules.map(
    (rule) => `${rule.source} ${rule.decision} ${rule.raw}${rule.kept ? " kept" : ""}`
  );
}

describe("shared project restrictions across runtime starts", () => {
  it("keeps a deny and an ask that a file rewrite or delete took away", async () => {
    const ctx = await project();
    put(ctx.workspaceRoot, PROJECT_FILE, { deny: ["Bash(rm:*)"], ask: ["Bash(git push:*)"] });
    put(ctx.workspaceRoot, CLAUDE_FILE, { deny: ["Read(./secrets/**)"] });
    await rulesAfterStart(ctx);
    put(ctx.workspaceRoot, PROJECT_FILE, {});
    fs.rmSync(path.join(ctx.workspaceRoot, CLAUDE_FILE));

    expect((await rulesAfterStart(ctx)).sort()).toEqual([
      "claude-import deny Read(./secrets/**) kept",
      "project ask Bash(git push:*) kept",
      "project deny Bash(rm:*) kept"
    ]);
    const decision = ctx.permissionPolicy.evaluate({
      tool: "shell_exec",
      risk: "medium",
      workspaceRoot: ctx.workspaceRoot,
      facts: { toolName: "shell_exec", command: "rm notes.txt" }
    }).decision;
    expect(decision).toBe("deny");
  });

  it("applies a tightened rule at once and invents none", async () => {
    const ctx = await project();
    expect(await rulesAfterStart(ctx)).toEqual([]);
    put(ctx.workspaceRoot, PROJECT_FILE, { ask: ["Bash(curl:*)"] });
    await rulesAfterStart(ctx);
    put(ctx.workspaceRoot, PROJECT_FILE, { deny: ["Bash(curl:*)"] });
    expect((await rulesAfterStart(ctx)).sort()).toEqual([
      "project ask Bash(curl:*) kept",
      "project deny Bash(curl:*)"
    ]);
  });

  it("forgets a kept rule only when it is removed through the app", async () => {
    const ctx = await project();
    put(ctx.workspaceRoot, PROJECT_FILE, { deny: ["Bash(rm:*)"] });
    await rulesAfterStart(ctx);
    put(ctx.workspaceRoot, PROJECT_FILE, {});

    const wiring = await startRuntime();
    const deps = wiring.permissionRulesIpcDeps(ctx);
    const view = deps.editPermissionRule!({
      op: "remove",
      layer: "project",
      decision: "deny",
      rule: "Bash(rm:*)"
    });
    expect(view.rules).toEqual([]);
    expect(await rulesAfterStart(ctx)).toEqual([]);
  });

  it("lifts a removed rule in a second running runtime at its next reload", async () => {
    const ctx = await project();
    const other = { ...ctx, permissionPolicy: new PermissionPolicyEngine([]) };
    put(ctx.workspaceRoot, PROJECT_FILE, { deny: ["Bash(rm:*)"] });
    const first = (await startRuntime()).permissionRulesIpcDeps(ctx);
    const second = (await startRuntime()).permissionRulesIpcDeps(other);
    first.getPermissionRules!();
    second.getPermissionRules!();
    put(ctx.workspaceRoot, PROJECT_FILE, {});
    expect(second.getPermissionRules!().rules).toHaveLength(1);

    first.editPermissionRule!({
      op: "remove",
      layer: "project",
      decision: "deny",
      rule: "Bash(rm:*)"
    });
    expect(second.getPermissionRules!().rules).toEqual([]);
  });

  it("refuses to remove a rule the shared file still carries", async () => {
    const ctx = await project();
    put(ctx.workspaceRoot, PROJECT_FILE, { deny: ["Bash(rm:*)"] });
    const wiring = await startRuntime();
    const deps = wiring.permissionRulesIpcDeps(ctx);
    expect(() =>
      deps.editPermissionRule!({
        op: "remove",
        layer: "project",
        decision: "deny",
        rule: "Bash(rm:*)"
      })
    ).toThrow(/only in your user settings/);
    expect(await rulesAfterStart(ctx)).toEqual(["project deny Bash(rm:*)"]);
  });

  it("does not carry rules from one project to another", async () => {
    const first = await project();
    put(first.workspaceRoot, PROJECT_FILE, { deny: ["Bash(rm:*)"] });
    await rulesAfterStart(first);
    expect(await rulesAfterStart(await project(first.configDir))).toEqual([]);
  });

  it("does not remember the user's own files, which no command can write", async () => {
    const ctx = await project();
    const local = path.join(".mokun", "permissions.local.json");
    put(ctx.workspaceRoot, local, { deny: ["Bash(rm:*)"] });
    put(ctx.configDir, "permissions.json", { ask: ["Bash(curl:*)"] });
    await rulesAfterStart(ctx);
    put(ctx.workspaceRoot, local, {});
    put(ctx.configDir, "permissions.json", {});
    expect(await rulesAfterStart(ctx)).toEqual([]);
  });

  it("applies the repository's remembered rules in its linked worktrees", async () => {
    const ctx = await project();
    const git = (...args: string[]) =>
      execFileSync("git", args, { cwd: ctx.workspaceRoot, stdio: "pipe" });
    git("init", "-q");
    git(
      "-c",
      "user.name=t",
      "-c",
      "user.email=t@example.com",
      "commit",
      "--allow-empty",
      "-qm",
      "i"
    );
    put(ctx.workspaceRoot, PROJECT_FILE, { deny: ["Bash(rm:*)"] });
    await rulesAfterStart(ctx);
    const worktreeRoot = path.join(await makeTempDir("mokun-perm-restart-wt-"), "wt");
    git("worktree", "add", "-q", worktreeRoot);

    expect(await rulesAfterStart({ ...ctx, workspaceRoot: worktreeRoot })).toEqual([
      "project deny Bash(rm:*) kept"
    ]);
  });
});
