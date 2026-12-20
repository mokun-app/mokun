import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { mcpOAuthStoragePath } from "@mokun/runtime";

import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import { mcpIpcDeps } from "./ipc-deps-mcp.js";
import { McpServerManager } from "./mcp-server-manager.js";
import { isMcpOAuthIdentityReferenced } from "./mcp-oauth-references.js";
import { mcpOAuthStorageDir } from "./mcp-runtime.js";

const URL_A = "https://mcp.trusted.example/mcp";
const URL_B = "https://mcp.other.example/mcp";

function serverJson(name: string, url: string, enabled = true): string {
  return JSON.stringify({ name, transport: "streamable-http", url, enabled });
}

function setup() {
  const root = makeTempDirSync("mokun-mcp-oauth-refs-");
  const configDir = path.join(root, "config");
  const chatWorkspace = path.join(configDir, "Chat Workspace");
  const projectA = path.join(configDir, "Chat Projects", "Projects", "project-a");
  const projectB = path.join(configDir, "Chat Projects", "Projects", "project-b");
  for (const dir of [chatWorkspace, projectA, projectB]) fs.mkdirSync(dir, { recursive: true });
  const ctx = {
    isChatMode: true,
    configDir,
    workspaceRoot: chatWorkspace,
    settings: {},
    sessionHost: { liveScopes: () => [] },
    reportError: vi.fn(),
    // Projects whose stacks are live; the focused one is the first.
    mcpStacks: {
      focusedRoot: () => projectA,
      roots: () => [projectA],
      ensure: async (root: string) => ({ root, tools: [] }),
      reload: async () => {}
    }
  } as unknown as GuiRuntimeContext;
  ctx.mcpServerManager = new McpServerManager(configDir, chatWorkspace);
  const storageDir = mcpOAuthStorageDir(configDir);
  fs.mkdirSync(storageDir, { recursive: true });
  return { ctx, deps: mcpIpcDeps(ctx), configDir, storageDir, projectA, projectB, chatWorkspace };
}

async function signIn(storageDir: string, name: string, url: string): Promise<void> {
  const state = { tokens: { access_token: "at-invented", token_type: "Bearer" } };
  fs.writeFileSync(mcpOAuthStoragePath(name, storageDir, url), JSON.stringify(state));
}

const stateExists = (storageDir: string, name: string, url: string) =>
  fs.existsSync(mcpOAuthStoragePath(name, storageDir, url));

describe("removing a server keeps shared OAuth state", () => {
  it("keeps the sign-in while another project lists the same name and URL, drops it with the last one", async () => {
    const { ctx, deps, storageDir, projectA, projectB } = setup();
    const manager = ctx.mcpServerManager;
    manager.forWorkspace(projectA).addProjectServer(serverJson("notes", URL_A));
    manager.forWorkspace(projectB).addProjectServer(serverJson("notes", URL_A));
    await signIn(storageDir, "notes", URL_A);

    await deps.removeMcpServer?.("notes", projectA);
    expect(stateExists(storageDir, "notes", URL_A)).toBe(true);

    await deps.removeMcpServer?.("notes", projectB);
    expect(stateExists(storageDir, "notes", URL_A)).toBe(false);
  });

  it("keeps it while the global config still lists the identity, even disabled", async () => {
    const { ctx, deps, storageDir, projectA } = setup();
    const manager = ctx.mcpServerManager;
    manager.addGlobalServer(serverJson("notes", URL_A, false));
    manager.forWorkspace(projectA).addProjectServer(serverJson("notes", URL_A));
    await signIn(storageDir, "notes", URL_A);

    await deps.removeMcpServer?.("notes", projectA);
    expect(stateExists(storageDir, "notes", URL_A)).toBe(true);
  });

  it("revokes only the removed identity when a same-named server has another URL", async () => {
    const { ctx, deps, storageDir, projectA, projectB } = setup();
    const manager = ctx.mcpServerManager;
    manager.forWorkspace(projectA).addProjectServer(serverJson("notes", URL_A));
    manager.forWorkspace(projectB).addProjectServer(serverJson("notes", URL_B));
    await signIn(storageDir, "notes", URL_A);
    await signIn(storageDir, "notes", URL_B);

    await deps.removeMcpServer?.("notes", projectA);
    expect(stateExists(storageDir, "notes", URL_A)).toBe(false);
    expect(stateExists(storageDir, "notes", URL_B)).toBe(true);
  });

  it("never revokes on disable", async () => {
    const { ctx, deps, storageDir, projectA } = setup();
    ctx.mcpServerManager.forWorkspace(projectA).addProjectServer(serverJson("notes", URL_A));
    await signIn(storageDir, "notes", URL_A);
    await deps.toggleMcpServer?.("notes", false, undefined, projectA);
    expect(stateExists(storageDir, "notes", URL_A)).toBe(true);
  });
});

describe("isMcpOAuthIdentityReferenced", () => {
  it("sees the process workspace and ignores a unreadable or foreign config", () => {
    const { ctx, configDir, projectA } = setup();
    const elsewhere = makeTempDirSync("mokun-mcp-oauth-refs-code-");
    ctx.mcpServerManager.forWorkspace(elsewhere).addProjectServer(serverJson("notes", URL_A));
    fs.mkdirSync(path.join(projectA, ".mokun"), { recursive: true });
    fs.writeFileSync(path.join(projectA, ".mokun", "mcp.json"), "{ not json");
    const identity = { name: "notes", url: `${URL_A}/` };
    expect(isMcpOAuthIdentityReferenced(identity, configDir, [])).toBe(false);
    expect(isMcpOAuthIdentityReferenced(identity, configDir, [elsewhere])).toBe(true);
    expect(
      isMcpOAuthIdentityReferenced({ name: "notes", url: URL_B }, configDir, [elsewhere])
    ).toBe(false);
  });
});
