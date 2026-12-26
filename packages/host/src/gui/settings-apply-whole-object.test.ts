// A settings write carries the whole object: what it lacks is removed, so a
// patch or an empty object must never reach disk.
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

import {
  getGlobalProviderSettingsPath,
  saveGlobalProviderSettings,
  type AppSettings
} from "@mokun/runtime";

import { settingsIpcDeps } from "./ipc-deps-settings.js";
import { createSettingsUpdater } from "./settings-apply.js";
import { createSessionHostFixture, GatedGateway } from "./test-support/session-host-fixture.js";

function setup() {
  const { ctx } = createSessionHostFixture(new GatedGateway(() => ({ content: "ok" })));
  const chatWorkspace = path.join(ctx.configDir, "Chat Workspace");
  const project = path.join(ctx.configDir, "Chat Projects", "Projects", "garden");
  for (const dir of [chatWorkspace, project]) fs.mkdirSync(dir, { recursive: true });
  ctx.isChatMode = true;
  ctx.workspaceRoot = chatWorkspace;
  ctx.settings = {
    ...ctx.settings,
    provider: "openrouter",
    defaultModel: "acme/model-x",
    customProviders: [{ id: "default", name: "Box", baseUrl: "https://llm.example.invalid/v1" }],
    enabledModels: [{ provider: "openrouter", model: "acme/model-x" }],
    providerOrder: ["openrouter"],
    mcpEnabled: true,
    projectKnowledgeEnabled: false
  };
  saveGlobalProviderSettings(ctx.configDir, ctx.settings);
  ctx.persistProjectSettingsOrThrow = vi.fn();
  ctx.mcpStacks = { ...ctx.mcpStacks, reload: async () => {} } as never;
  ctx.projectKnowledgeIndex = undefined;
  ctx.projectKnowledgeFreshness = undefined;
  ctx.webSearchOptionsFromSettings = () => ({}) as never;
  ctx.docsyncController = { toggleEnabled: () => {} } as never;
  ctx.skillService = { setEnabled: () => {} } as never;
  const host = new Proxy(ctx, {
    get: (target, key, receiver) =>
      key in target ? Reflect.get(target, key, receiver) : () => undefined
  });
  const deps = settingsIpcDeps(host, createSettingsUpdater(host));
  const storedGlobal = () => fs.readFileSync(getGlobalProviderSettingsPath(ctx.configDir), "utf8");
  return { ctx, deps, project, storedGlobal };
}

describe("a settings write that is not the whole object", () => {
  it.each([
    ["an empty object", {}],
    ["a patch", { enabledModels: [] }]
  ])("is refused for %s and changes nothing", async (_name, partial) => {
    const { ctx, deps, project, storedGlobal } = setup();
    const before = storedGlobal();
    const settings = ctx.settings;

    for (const options of [
      {},
      { workspaceRoot: project, scope: "project" as const, clearOverrides: ["mcpEnabled"] }
    ]) {
      await expect(
        deps.updateSettings!(partial as unknown as AppSettings, options)
      ).rejects.toThrow(/whole settings object/);
    }

    expect(storedGlobal()).toBe(before);
    expect(ctx.settings).toBe(settings);
  });

  it("clears a project's override when the whole object comes with it", async () => {
    const { deps, project, storedGlobal } = setup();
    const scope = { workspaceRoot: project, scope: "project" as const };
    await deps.updateSettings!({ ...deps.getSettings!(scope), mcpEnabled: false }, scope);
    expect(deps.getSettings!(scope).mcpEnabled).toBe(false);

    await deps.updateSettings!(deps.getSettings!(scope), {
      ...scope,
      clearOverrides: ["mcpEnabled"]
    });

    expect(deps.getSettings!(scope).mcpEnabled).toBe(true);
    expect(JSON.parse(storedGlobal())).toMatchObject({
      provider: "openrouter",
      defaultModel: "acme/model-x",
      customProviders: [{ id: "default", baseUrl: "https://llm.example.invalid/v1" }],
      enabledModels: [{ provider: "openrouter", model: "acme/model-x" }]
    });
  });
});
