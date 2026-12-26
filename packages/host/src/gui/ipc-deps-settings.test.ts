// getSettings / updateSettings take an optional chat project folder: its
// project-scoped keys are that project's own, everything else is as without it.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

import type { AppSettings } from "@mokun/runtime";

import { workingFolderIpcDeps } from "./ipc-deps-project.js";
import { settingsIpcDeps } from "./ipc-deps-settings.js";
import { createSettingsUpdater } from "./settings-apply.js";
import { createSessionHostFixture, GatedGateway } from "./test-support/session-host-fixture.js";

function setup() {
  const { ctx } = createSessionHostFixture(new GatedGateway(() => ({ content: "ok" })));
  const chatWorkspace = path.join(ctx.configDir, "Chat Workspace");
  const projectA = path.join(ctx.configDir, "Chat Projects", "Projects", "alpha");
  const projectB = path.join(ctx.configDir, "Chat Projects", "Projects", "beta");
  for (const dir of [chatWorkspace, projectA, projectB]) fs.mkdirSync(dir, { recursive: true });
  ctx.isChatMode = true;
  ctx.workspaceRoot = chatWorkspace;
  // Boot keeps `cd` on the allowlist and has migrated the provider list; without them every save would count as a change.
  ctx.settings = {
    ...ctx.settings,
    providerOrder: ["lmstudio"],
    projectKnowledgeEnabled: false,
    allowedCommands: [...ctx.settings.allowedCommands, "cd"]
  };
  ctx.persistProjectSettingsOrThrow = vi.fn();
  const reloadMcp = vi.fn(async () => {});
  ctx.mcpStacks = { ...ctx.mcpStacks, reload: reloadMcp } as never;
  ctx.projectKnowledgeIndex = undefined;
  ctx.projectKnowledgeFreshness = undefined;
  ctx.webSearchOptionsFromSettings = () => ({}) as never;
  ctx.docsyncController = { toggleEnabled: () => {} } as never;
  const setEnabled = vi.fn();
  ctx.skillService = { setEnabled } as never;
  const host = new Proxy(ctx, {
    get: (target, key, receiver) =>
      key in target ? Reflect.get(target, key, receiver) : () => undefined
  });
  const deps = settingsIpcDeps(host, createSettingsUpdater(host));
  return { ctx, deps, chatWorkspace, projectA, projectB, setEnabled, reloadMcp };
}

const storedKeys = (root: string): Record<string, unknown> =>
  JSON.parse(fs.readFileSync(path.join(root, ".mokun", "settings.json"), "utf8")) as Record<
    string,
    unknown
  >;

describe("settings IPC for a chat project", () => {
  it("answers with the project's own values and the process values without a folder", async () => {
    const { ctx, deps, projectA, projectB, reloadMcp } = setup();
    ctx.settings = { ...ctx.settings, mcpEnabled: true };
    await deps.updateSettings!(
      { ...deps.getSettings!({ workspaceRoot: projectA }), mcpEnabled: false },
      {
        workspaceRoot: projectA
      }
    );

    expect(deps.getSettings!({ workspaceRoot: projectA }).mcpEnabled).toBe(false);
    // Only that project's MCP stack follows its own toggle.
    expect(reloadMcp).toHaveBeenCalledTimes(1);
    expect(reloadMcp).toHaveBeenCalledWith(projectA);
    expect(deps.getSettings!({ workspaceRoot: projectB }).mcpEnabled).toBe(true);
    expect(deps.getSettings!().mcpEnabled).toBe(true);
    expect(deps.getSettings!({}).mcpEnabled).toBe(true);
  });

  it("saves a project-scoped change for that project alone", async () => {
    const { ctx, deps, projectA, projectB, setEnabled } = setup();
    const before = ctx.settings;

    await deps.updateSettings!(
      {
        ...deps.getSettings!({ workspaceRoot: projectB }),
        skillsEnabled: false,
        autoMemoryEnabled: false
      },
      { workspaceRoot: projectB }
    );

    expect(storedKeys(projectB)).toEqual({ skillsEnabled: false, autoMemoryEnabled: false });
    expect(fs.existsSync(path.join(projectA, ".mokun", "settings.json"))).toBe(false);
    expect(ctx.settings).toBe(before);
    expect(deps.getSettings!({ workspaceRoot: projectA }).skillsEnabled).toBe(true);
    expect(setEnabled).not.toHaveBeenCalled();
  });

  it("applies the other keys as without a folder", async () => {
    const { ctx, deps, projectB } = setup();
    await deps.updateSettings!(
      { ...deps.getSettings!({ workspaceRoot: projectB }), maxTurns: 21 },
      { workspaceRoot: projectB }
    );
    expect(ctx.settings.maxTurns).toBe(21);
    expect(fs.existsSync(path.join(projectB, ".mokun", "settings.json"))).toBe(false);
  });

  it("treats a folder that is no chat project like no folder", async () => {
    const { ctx, deps } = setup();
    const outside = path.join(ctx.configDir, "elsewhere");
    fs.mkdirSync(outside, { recursive: true });

    await deps.updateSettings!({ ...ctx.settings, autoMemoryEnabled: false } as AppSettings, {
      workspaceRoot: outside
    });
    expect(ctx.settings.autoMemoryEnabled).toBe(false);
    expect(fs.existsSync(path.join(outside, ".mokun"))).toBe(false);
    expect(deps.getSettings!({ workspaceRoot: outside }).autoMemoryEnabled).toBe(false);
  });

  it("reports each project's own document-search switch to the Index pane", async () => {
    const { ctx, deps, projectA, projectB, chatWorkspace } = setup();
    ctx.settings = { ...ctx.settings, projectKnowledgeEnabled: true };
    await deps.updateSettings!(
      { ...deps.getSettings!({ workspaceRoot: projectA }), projectKnowledgeEnabled: false },
      { workspaceRoot: projectA }
    );
    const knowledge = workingFolderIpcDeps(ctx);

    expect(knowledge.getProjectKnowledgeEnabled(projectA)).toBe(false);
    expect(knowledge.getProjectKnowledgeEnabled(projectB)).toBe(true);
    // Without a folder: the chat on screen (here the shared space, which inherits the process value).
    expect(knowledge.getProjectKnowledgeEnabled()).toBe(true);
    expect(knowledge.getProjectKnowledgeEnabled(chatWorkspace)).toBe(true);
  });
});
