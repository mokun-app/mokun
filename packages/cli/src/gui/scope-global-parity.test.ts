// The point of the app scope: a code runtime and a chat runtime on one config
// dir answer the Settings pages' calls with `scope: "global"` identically.
import fs from "node:fs";
import path from "node:path";
import { makeTempDirSync } from "@mokun/core/test-support";
import { defaultSettings, updateGlobalProjectDefaults, type AppSettings } from "@mokun/runtime";
import { describe, expect, it, vi } from "vitest";

import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import { mcpIpcDeps } from "./ipc-deps-mcp.js";
import { settingsIpcDeps } from "./ipc-deps-settings.js";
import { skillIpcDeps } from "./ipc-deps-skills.js";
import { McpServerManager } from "./mcp-server-manager.js";

const SERVER = JSON.stringify({ mcpServers: { notes: { command: "node", args: ["n.js"] } } });

function runtime(configDir: string, workspaceRoot: string, isChatMode: boolean) {
  const skills = [
    { id: "notes", name: "Notes", description: "d", source: "global" },
    { id: "own", name: "Own", description: "d", source: "project" }
  ];
  const service = { discover: () => service, listMeta: () => skills, getById: () => undefined };
  const ctx = {
    isChatMode,
    configDir,
    workspaceRoot,
    settings: { ...defaultSettings } as AppSettings,
    reportError: vi.fn(),
    sessionHost: { hasFocus: () => false },
    persistProjectSettingsOrThrow: () => undefined,
    mcpStacks: {
      focusedRoot: () => workspaceRoot,
      ensure: async (root: string) => ({
        root,
        tools: [],
        bridge: {
          getHealth: () => ({
            listAwaitingAuthorization: () => [],
            signInReason: () => undefined,
            getSnapshot: () => ({ lastError: null, lastFailureAt: null })
          })
        }
      }),
      reload: vi.fn(async () => undefined),
      reloadAll: vi.fn(async () => undefined),
      refreshDisabledTools: vi.fn()
    },
    skillService: { forProject: () => service, ...service },
    applySkillFilter: vi.fn(),
    bumpSkillsVersion: vi.fn()
  } as unknown as GuiRuntimeContext;
  ctx.mcpServerManager = new McpServerManager(configDir, workspaceRoot);
  const updater = {
    applySettingsUpdate: vi.fn(async () => undefined),
    applyProjectSettingsUpdate: vi.fn(async () => undefined),
    syncInMemorySettingsFromGlobalProvider: () => undefined
  };
  return {
    ctx,
    updater,
    mcp: mcpIpcDeps(ctx),
    skills: skillIpcDeps(ctx),
    settings: settingsIpcDeps(ctx, updater as never)
  };
}

describe("scope: global answers the same from a code and a chat runtime", () => {
  const base = makeTempDirSync("mokun-scope-parity-");
  const configDir = path.join(base, "config");
  const chatRoot = path.join(configDir, "Chat Workspace");
  const codeRoot = path.join(base, "code");
  for (const dir of [chatRoot, codeRoot]) fs.mkdirSync(dir, { recursive: true });
  updateGlobalProjectDefaults(configDir, { mcpEnabled: true });
  const chat = runtime(configDir, chatRoot, true);
  const code = runtime(configDir, codeRoot, false);

  it("listMcpServers", async () => {
    await code.mcp.addMcpServer(SERVER, true, undefined, "global");
    const names = async (r: typeof chat) =>
      (await r.mcp.listMcpServers({ scope: "global" })).servers
        .map((s: { name: string }) => s.name)
        .filter((n: string) => n === "notes");
    expect(await names(chat)).toEqual(["notes"]);
    expect(await names(code)).toEqual(await names(chat));
  });

  it("listSkills", async () => {
    const rows = async (r: typeof chat) =>
      (await r.skills.listSkills(undefined, "global")).map((s) => s.id);
    expect(await rows(code)).toEqual(["notes"]);
    expect(await rows(code)).toEqual(await rows(chat));
  });

  it("getSettings", () => {
    const view = (r: typeof chat) => {
      const s = r.settings.getSettings!({ scope: "global" });
      return [s.mcpEnabled, s.skillsEnabled];
    };
    expect(view(code)).toEqual(view(chat));
  });

  it("updateSettings writes the app, never a project's override", async () => {
    for (const r of [chat, code]) {
      await r.settings.updateSettings!({ ...r.ctx.settings }, { scope: "global" });
      expect(r.updater.applySettingsUpdate).toHaveBeenCalledTimes(1);
      expect(r.updater.applyProjectSettingsUpdate).not.toHaveBeenCalled();
    }
  });
});

describe("scope: project without a root in a code runtime", () => {
  it("means the process workspace, for settings and the switches they return", async () => {
    const base2 = makeTempDirSync("mokun-scope-code-");
    const configDir2 = path.join(base2, "config");
    const root = path.join(base2, "code");
    fs.mkdirSync(root, { recursive: true });
    const code = runtime(configDir2, root, false);

    await code.settings.updateSettings!(
      { ...code.ctx.settings, skillsEnabled: false },
      { scope: "project" }
    );
    expect(code.updater.applyProjectSettingsUpdate).toHaveBeenCalledWith(
      path.resolve(root),
      expect.anything(),
      expect.anything()
    );
    expect(code.settings.getSettings!({ scope: "project" })).toBeTruthy();
    expect(code.skills.switchesOf!(undefined, "project").skillsEnabled.origin).toBe("global");
  });

  it("is refused in a chat runtime that names no project", async () => {
    const base2 = makeTempDirSync("mokun-scope-chat-");
    const configDir2 = path.join(base2, "config");
    const root = path.join(configDir2, "Chat Workspace");
    fs.mkdirSync(root, { recursive: true });
    const chat = runtime(configDir2, root, true);
    expect(() =>
      chat.settings.updateSettings!({ ...chat.ctx.settings }, { scope: "project" })
    ).toThrow(/needs the project/);
  });
});

describe("toggle, remove and disabled tools in a code runtime", () => {
  it("act on the app config for a global server, with or without a scope", async () => {
    const base2 = makeTempDirSync("mokun-scope-mcp-");
    const configDir2 = path.join(base2, "config");
    const root = path.join(base2, "code");
    fs.mkdirSync(root, { recursive: true });
    const code = runtime(configDir2, root, false);
    await code.mcp.addMcpServer(SERVER, true, undefined, "global");
    const file = path.join(configDir2, "mcp.json");
    const entry = () =>
      JSON.parse(fs.readFileSync(file, "utf8")).servers.find(
        (s: { name: string }) => s.name === "notes"
      );

    await code.mcp.toggleMcpServer("notes", false);
    expect(entry().enabled).toBe(false);
    code.mcp.setMcpDisabledTools("notes", ["a"]);
    expect(entry().disabledTools).toEqual(["a"]);
    await code.mcp.removeMcpServer("notes");
    expect(entry()).toBeUndefined();
    expect(fs.existsSync(path.join(root, ".mokun", "mcp.json"))).toBe(false);
  });
});
