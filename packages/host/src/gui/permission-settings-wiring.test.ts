import fs from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";
import { PermissionPolicyEngine } from "@mokun/runtime";

import { makeTempDir } from "@mokun/core/test-support";
import {
  clearSessionPermissionGrants,
  ensurePermissionSettings,
  permissionRulesIpcDeps,
  rememberUserAllowRule
} from "./permission-settings-wiring.js";
import { setSessionPermissionGrants } from "@mokun/runtime";

describe("permissionRulesIpcDeps", () => {
  it("writes a user rule, reloads the engine, and returns the refreshed view", async () => {
    const ctx = {
      configDir: await makeTempDir("mokun-perm-wiring-config-"),
      workspaceRoot: await makeTempDir("mokun-perm-wiring-ws-"),
      permissionPolicy: new PermissionPolicyEngine([])
    };
    const deps = permissionRulesIpcDeps(ctx);
    const decide = () =>
      ctx.permissionPolicy.evaluate({
        tool: "mcp_perm_wiring_probe_x",
        risk: "medium",
        workspaceRoot: ctx.workspaceRoot,
        facts: { toolName: "mcp_perm_wiring_probe_x", mcpServerId: "perm_wiring_probe" }
      }).decision;

    deps.getPermissionRules!();
    expect(decide()).toBe("ask");

    const view = deps.editPermissionRule!({
      op: "add",
      layer: "user",
      decision: "allow",
      rule: "mcp__perm_wiring_probe"
    });
    expect(view.rules).toContainEqual({
      raw: "mcp__perm_wiring_probe",
      decision: "allow",
      source: "user"
    });
    expect(view.editableLayers.map((layer) => [layer.source, layer.allowHonored])).toEqual([
      ["user", true],
      ["local", false]
    ]);
    expect(decide()).toBe("allow");

    deps.editPermissionRule!({
      op: "remove",
      layer: "user",
      decision: "allow",
      rule: "mcp__perm_wiring_probe"
    });
    expect(decide()).toBe("ask");
  });
});

describe("rememberUserAllowRule", () => {
  it("writes the dialog's host rule as a user allow and the engine honours it on reload", async () => {
    const ctx = {
      configDir: await makeTempDir("mokun-perm-remember-config-"),
      workspaceRoot: await makeTempDir("mokun-perm-remember-ws-"),
      permissionPolicy: new PermissionPolicyEngine([])
    };
    const decide = (action: string) =>
      ctx.permissionPolicy.evaluate({
        tool: "browser",
        risk: "medium",
        workspaceRoot: ctx.workspaceRoot,
        facts: {
          toolName: "browser",
          url: "https://shop.example.com/cart",
          ...(action === "type" ? { textEntry: true } : {})
        }
      }).decision;
    ensurePermissionSettings(ctx, ctx.workspaceRoot);
    expect(decide("click")).toBe("ask");

    rememberUserAllowRule(ctx, "browser(domain:shop.example.com)");
    ensurePermissionSettings(ctx, ctx.workspaceRoot);
    expect(decide("click")).toBe("allow");
    expect(decide("type")).toBe("ask");
    expect(permissionRulesIpcDeps(ctx).getPermissionRules!().rules).toContainEqual({
      raw: "browser(domain:shop.example.com)",
      decision: "allow",
      source: "user",
      site: true
    });
  });
});

describe("websites among the rules", () => {
  it("marks a website the user allowed, and no other rule", async () => {
    const ctx = {
      configDir: await makeTempDir("mokun-perm-site-config-"),
      workspaceRoot: await makeTempDir("mokun-perm-site-ws-"),
      permissionPolicy: new PermissionPolicyEngine([])
    };
    const deps = permissionRulesIpcDeps(ctx);
    const add = (decision: "allow" | "deny", rule: string) =>
      deps.editPermissionRule!({ op: "add", layer: "user", decision, rule });
    add("allow", "browser(domain:weather.example)");
    add("allow", "Bash(npm test:*)");
    const view = add("deny", "browser(domain:shop.example)") as {
      rules: Array<{ raw: string; site?: true }>;
    };
    expect(view.rules.filter((rule) => rule.site).map((rule) => rule.raw)).toEqual([
      "browser(domain:weather.example)"
    ]);
  });
});

describe("session permission grants", () => {
  it("parses rules, reports the rejected ones and scopes the grant to the session", () => {
    const ctx = { permissionPolicy: new PermissionPolicyEngine([]) };
    const rejected = setSessionPermissionGrants(ctx, "s1", ["Bash(git status:*)", "Bash("]);
    expect(rejected).toEqual(["Bash("]);
    const run = (sessionId: string) =>
      ctx.permissionPolicy.evaluate({
        tool: "shell_exec",
        risk: "medium",
        sessionId,
        workspaceRoot: "/ws",
        facts: { toolName: "shell_exec", command: "git status" }
      }).decision;
    expect(run("s1")).toBe("allow");
    expect(run("s2")).toBe("ask");
    clearSessionPermissionGrants(ctx, "s1");
    expect(run("s1")).toBe("ask");
  });
});

describe("deny rules are monotonic within a process", () => {
  const setup = async () => {
    const ctx = {
      configDir: await makeTempDir("mokun-perm-floor-config-"),
      workspaceRoot: await makeTempDir("mokun-perm-floor-ws-"),
      permissionPolicy: new PermissionPolicyEngine([])
    };
    const file = path.join(ctx.workspaceRoot, ".mokun", "permissions.json");
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const write = (deny: string[]) => {
      fs.writeFileSync(file, JSON.stringify({ permissions: { deny } }));
      const future = new Date(Date.now() + 5000 * (1 + Math.random() * 1000));
      fs.utimesSync(file, future, future);
    };
    const raws = () =>
      ensurePermissionSettings(ctx, ctx.workspaceRoot)!.rules.map((rule) => rule.raw);
    return { ctx, write, raws };
  };

  it("keeps a deny the file lost, and applies one the file gained", async () => {
    const { write, raws } = await setup();
    write(["Bash(git push*)"]);
    expect(raws()).toContain("Bash(git push*)");
    write(["Bash(rm -rf*)"]);
    expect(raws()).toEqual(expect.arrayContaining(["Bash(git push*)", "Bash(rm -rf*)"]));
  });

  it("lets the user's own editor remove it", async () => {
    const { ctx, write, raws } = await setup();
    write([]);
    const deps = permissionRulesIpcDeps(ctx);
    deps.editPermissionRule!({
      op: "add",
      layer: "local",
      decision: "deny",
      rule: "Bash(git push*)"
    });
    expect(raws()).toContain("Bash(git push*)");
    deps.editPermissionRule!({
      op: "remove",
      layer: "local",
      decision: "deny",
      rule: "Bash(git push*)"
    });
    expect(raws()).not.toContain("Bash(git push*)");
  });
});
