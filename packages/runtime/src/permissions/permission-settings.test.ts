import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import { evaluatePermissionRules } from "./permission-rules.js";
import {
  describePermissionSettings,
  loadPermissionSettings,
  managedPermissionsPath
} from "./permission-settings.js";

async function write(file: string, value: unknown): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify(value), "utf8");
}

describe("layered permission settings", () => {
  it("merges layers, keeps project deny/ask, and ignores project/imported allow rules", async () => {
    const home = await makeTempDir("mokun-perm-home-");
    const config = await makeTempDir("mokun-perm-config-");
    const ws = await makeTempDir("mokun-perm-ws-");
    await write(path.join(config, "permissions.json"), {
      permissions: { allow: ["Bash(npm test:*)"], defaultMode: "acceptEdits" }
    });
    await write(path.join(ws, ".mokun", "permissions.json"), {
      permissions: { deny: ["Read(./.env)"], allow: ["Bash"], defaultMode: "full-auto" }
    });
    await write(path.join(ws, ".claude", "settings.json"), {
      permissions: { ask: ["Bash(git push:*)"], allow: ["Bash(curl:*)"] }
    });
    const loaded = loadPermissionSettings({
      configDir: config,
      workspaceRoot: ws,
      homeDir: home,
      managedPath: path.join(home, "none.json")
    });
    expect(loaded.rules.map((r) => `${r.decision}:${r.raw}:${r.source}`).sort()).toEqual([
      "allow:Bash(npm test:*):user",
      "ask:Bash(git push:*):claude-import",
      "deny:Read(./.env):project"
    ]);
    expect(loaded.ignoredAllowRules).toHaveLength(2);
    // Only the user's own file sets the default mode — a repo cannot pick full-auto.
    expect(loaded.defaultMode).toBe("accept-edits");
  });

  it("keeps the managed default mode over a user file", async () => {
    const home = await makeTempDir("mokun-perm-managed-home-");
    const config = await makeTempDir("mokun-perm-managed-config-");
    const ws = await makeTempDir("mokun-perm-managed-ws-");
    const managedPath = path.join(home, "managed.json");
    await write(managedPath, { permissions: { defaultMode: "plan" } });
    await write(path.join(config, "permissions.json"), {
      permissions: { defaultMode: "bypassPermissions" }
    });
    const loaded = loadPermissionSettings({
      configDir: config,
      workspaceRoot: ws,
      homeDir: home,
      managedPath
    });
    expect(loaded.defaultMode).toBe("plan");
  });

  it("reports invalid JSON without throwing", async () => {
    const config = await makeTempDir("mokun-perm-bad-");
    const ws = await makeTempDir("mokun-perm-bad-ws-");
    await mkdir(config, { recursive: true });
    await writeFile(path.join(config, "permissions.json"), "{nope", "utf8");
    const loaded = loadPermissionSettings({ configDir: config, workspaceRoot: ws, homeDir: ws });
    expect(loaded.errors[0]).toMatch(/permissions\.json/);
    // The unreadable layer may have held a deny: shell / edit / network calls ask.
    const facts = { toolName: "shell_exec", command: "ls" };
    expect(evaluatePermissionRules(loaded.rules, facts, ws)?.decision).toBe("ask");
    expect(
      evaluatePermissionRules(
        loaded.rules,
        { toolName: "web_fetch", url: "https://a.example/" },
        ws
      )?.decision
    ).toBe("ask");
    expect(
      evaluatePermissionRules(loaded.rules, { toolName: "workspace_read" }, ws)
    ).toBeUndefined();
    expect(describePermissionSettings(loaded).rules).toEqual([]);
  });

  it("refuses shell, edit and network when the managed policy file is unreadable", async () => {
    const home = await makeTempDir("mokun-perm-managed-bad-");
    const config = await makeTempDir("mokun-perm-managed-bad-cfg-");
    const ws = await makeTempDir("mokun-perm-managed-bad-ws-");
    const managedPath = path.join(home, "managed.json");
    await writeFile(managedPath, '{"permissions": {"deny": ["Bash(rm:*)",]}}', "utf8");
    const loaded = loadPermissionSettings({
      configDir: config,
      workspaceRoot: ws,
      homeDir: home,
      managedPath
    });
    expect(loaded.errors).toHaveLength(1);
    expect(
      evaluatePermissionRules(loaded.rules, { toolName: "shell_exec", command: "ls" }, ws)?.decision
    ).toBe("deny");
  });

  it("fails closed on an unparseable or non-string deny / ask entry, not an allow one", async () => {
    const home = await makeTempDir("mokun-perm-rule-bad-");
    const config = await makeTempDir("mokun-perm-rule-bad-cfg-");
    const ws = await makeTempDir("mokun-perm-rule-bad-ws-");
    await write(path.join(ws, ".mokun", "permissions.json"), {
      permissions: { deny: ["WebFetch(domain:)", 7], ask: ["Bash(git push:*)"] }
    });
    const loaded = loadPermissionSettings({
      configDir: config,
      workspaceRoot: ws,
      homeDir: home,
      managedPath: path.join(home, "none.json")
    });
    expect(loaded.errors).toHaveLength(2);
    expect(loaded.rules.filter((rule) => rule.failClosed)).toHaveLength(2);
    expect(
      evaluatePermissionRules(loaded.rules, { toolName: "workspace_create", paths: ["a.ts"] }, ws)
        ?.decision
    ).toBe("ask");

    await write(path.join(config, "permissions.json"), {
      permissions: { allow: ["Bash(", "WebFetch(domain:)"] }
    });
    const cleanWs = await makeTempDir("mokun-perm-rule-bad-clean-");
    const allowOnly = loadPermissionSettings({
      configDir: config,
      workspaceRoot: cleanWs,
      homeDir: home,
      managedPath: path.join(home, "none.json")
    });
    expect(allowOnly.errors).toHaveLength(2);
    expect(allowOnly.rules.filter((rule) => rule.failClosed)).toHaveLength(0);
  });
});

describe("describePermissionSettings", () => {
  it("lists every layer file with existence, the rules by source, and ignored allows", async () => {
    const payload = describePermissionSettings({
      rules: [{ raw: "Bash(rm:*)", decision: "deny", source: "project", tools: ["shell_exec"] }],
      ignoredAllowRules: ["project: Bash"],
      errors: [],
      files: [{ path: "/nonexistent/mokun/permissions.json", source: "user" }]
    });
    expect(payload).toEqual({
      files: [{ path: "/nonexistent/mokun/permissions.json", source: "user", exists: false }],
      editableLayers: [
        { source: "user", path: "/nonexistent/mokun/permissions.json", allowHonored: true }
      ],
      rules: [{ raw: "Bash(rm:*)", decision: "deny", source: "project" }],
      ignoredAllowRules: ["project: Bash"],
      errors: []
    });
  });
});

describe("fail-closed shapes", () => {
  async function loadWith(
    content: string,
    layer: "managed" | "project"
  ): Promise<{ loaded: ReturnType<typeof loadPermissionSettings>; ws: string }> {
    const home = await makeTempDir("mokun-perm-shape-");
    const config = await makeTempDir("mokun-perm-shape-cfg-");
    const ws = await makeTempDir("mokun-perm-shape-ws-");
    const file =
      layer === "managed"
        ? path.join(home, "managed.json")
        : path.join(ws, ".mokun", "permissions.json");
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, content, "utf8");
    const loaded = loadPermissionSettings({
      configDir: config,
      workspaceRoot: ws,
      homeDir: home,
      managedPath: layer === "managed" ? file : path.join(home, "none.json")
    });
    return { loaded, ws };
  }

  it("an unparseable mcp__ deny covers every MCP tool, other bad rules do not", async () => {
    const { loaded, ws } = await loadWith(
      JSON.stringify({ permissions: { deny: ["mcp__*"] } }),
      "project"
    );
    const mcp = { toolName: "mcp_github_create_issue", mcpServerId: "github" };
    expect(evaluatePermissionRules(loaded.rules, mcp, ws)?.decision).toBe("ask");
    const other = await loadWith(JSON.stringify({ permissions: { deny: ["Bash(("] } }), "project");
    expect(evaluatePermissionRules(other.loaded.rules, mcp, other.ws)).toBeUndefined();
    const managed = await loadWith(
      JSON.stringify({ permissions: { deny: ["MCP__*"] } }),
      "managed"
    );
    expect(evaluatePermissionRules(managed.loaded.rules, mcp, managed.ws)?.decision).toBe("deny");
  });

  it.each([
    ['{"permissions": "deny everything"}', "project"],
    ['{"permissions": null}', "project"],
    ['{"permissions": ["Bash"]}', "project"],
    ['{"deny": ["Bash"]}', "project"],
    ['"nope"', "managed"],
    ["[]", "managed"]
  ] as const)("reports and fails closed on %s", async (content, layer) => {
    const { loaded, ws } = await loadWith(content, layer);
    expect(loaded.errors).toHaveLength(1);
    expect(
      evaluatePermissionRules(loaded.rules, { toolName: "shell_exec", command: "ls" }, ws)?.decision
    ).toBe(layer === "managed" ? "deny" : "ask");
  });

  it("a non-object top level in a non-managed file is reported but not blocking", async () => {
    const { loaded, ws } = await loadWith("[]", "project");
    expect(loaded.errors).toHaveLength(1);
    expect(
      evaluatePermissionRules(loaded.rules, { toolName: "shell_exec", command: "ls" }, ws)
    ).toBeUndefined();
  });
});

describe("rejected allow rules in settings", () => {
  it("names a public suffix as such, not as unparseable", async () => {
    const home = await makeTempDir("mokun-perm-home-");
    const config = await makeTempDir("mokun-perm-config-");
    await write(path.join(config, "permissions.json"), {
      permissions: { allow: ["WebFetch(domain:github.io)"] }
    });
    const loaded = loadPermissionSettings({
      configDir: config,
      workspaceRoot: await makeTempDir("mokun-perm-ws-"),
      homeDir: home,
      managedPath: path.join(home, "none.json")
    });
    expect(loaded.errors).toHaveLength(1);
    expect(loaded.errors[0]).toMatch(/public suffix/);
    expect(loaded.errors[0]).not.toMatch(/unparseable/);
  });
});

describe("managedPermissionsPath", () => {
  it("is a folder only administrators can write, per platform", () => {
    expect(managedPermissionsPath("darwin", {})).toBe(
      "/Library/Application Support/Mokun/managed-permissions.json"
    );
    expect(managedPermissionsPath("win32", { ProgramFiles: "D:\\Programme" })).toBe(
      "D:\\Programme\\Mokun\\managed-permissions.json"
    );
    expect(managedPermissionsPath("win32", {})).toBe(
      "C:\\Program Files\\Mokun\\managed-permissions.json"
    );
    expect(managedPermissionsPath("linux", {})).toBe("/etc/mokun/managed-permissions.json");
  });
});
