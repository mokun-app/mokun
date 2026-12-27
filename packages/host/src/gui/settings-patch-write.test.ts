// `patchSettings` through the router: a write of a few keys, applied to what the runtime holds.
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  IpcServer,
  getGlobalProviderSettingsPath,
  saveGlobalProviderSettings,
  type IpcServerDeps
} from "@mokun/runtime";

import { settingsIpcDeps } from "./ipc-deps-settings.js";
import { createSettingsUpdater } from "./settings-apply.js";
import { createSessionHostFixture, GatedGateway } from "./test-support/session-host-fixture.js";

const BOX = "https://llm.example.invalid/v1";

const servers: IpcServer[] = [];
afterEach(() => {
  for (const server of servers.splice(0)) server.stop();
});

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
    openRouterApiKey: "sk-test-router",
    providerApiKeys: { zai: "sk-test-zai" },
    customProviders: [
      { id: "default", name: "Box", baseUrl: BOX, apiKey: "sk-test-box" },
      { id: "lab", name: "Lab", baseUrl: "https://lab.example.invalid/v1" }
    ],
    customProviderBaseUrl: BOX,
    customProviderApiKey: "sk-test-box",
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
  const server = new IpcServer(
    {
      ...deps,
      store: ctx.store,
      localLibrary: undefined,
      agentController: { getToolDiagnostics: () => ({}) },
      workspaceRoot: ctx.workspaceRoot,
      getWorkspaceSummary: () => "",
      getAvailableModels: () => []
    } as unknown as IpcServerDeps,
    0,
    { authToken: "patch-token" }
  );
  servers.push(server);
  let port: Promise<number> | undefined;
  /** One client of the runtime; its answer is the result, a refusal throws. */
  const client = () => async (params: unknown) => {
    port ??= server.start();
    const response = await fetch(`http://127.0.0.1:${await port}/api/action`, {
      method: "POST",
      headers: { "x-mokun-token": "patch-token" },
      body: JSON.stringify({ id: "1", method: "patchSettings", params })
    });
    const answer = (await response.json()) as { result?: unknown; error?: { message: string } };
    if (answer.error) throw new Error(answer.error.message);
    return answer.result;
  };
  const storedGlobal = () => fs.readFileSync(getGlobalProviderSettingsPath(ctx.configDir), "utf8");
  return { ctx, deps, project, client, storedGlobal };
}

describe("patchSettings", () => {
  it("keeps the writes of two clients that did not see each other", async () => {
    const { ctx, client } = setup();
    const desktop = client();
    const terminal = client();

    await Promise.all([
      desktop({ patch: { customProviders: { lab: { name: "Bench" } } } }),
      terminal({ patch: { providerApiKeys: { mistral2: "sk-test-other" } } }),
      desktop({ patch: { enabledModels: { openrouter: { "acme/model-y": {} } } } }),
      terminal({ patch: { showTokenCounts: false } })
    ]);

    expect(ctx.settings.customProviders?.map((slot) => slot.name)).toEqual(["Box", "Bench"]);
    expect(ctx.settings.providerApiKeys).toEqual({
      zai: "sk-test-zai",
      mistral2: "sk-test-other"
    });
    expect(ctx.settings.enabledModels?.map((entry) => entry.model)).toEqual([
      "acme/model-x",
      "acme/model-y"
    ]);
    expect(ctx.settings.showTokenCounts).toBe(false);
  });

  it("keeps a secret a blank stands for, removes it for null, and echoes none", async () => {
    const { ctx, client, storedGlobal } = setup();
    const patch = client();

    const answer = await patch({
      patch: {
        openRouterApiKey: "",
        providerApiKeys: { zai: "" },
        customProviders: { default: { apiKey: "", name: "Attic" } }
      }
    });
    expect(answer).toEqual({ success: true });
    expect(ctx.settings.openRouterApiKey).toBe("sk-test-router");
    expect(ctx.settings.providerApiKeys).toEqual({ zai: "sk-test-zai" });
    expect(ctx.settings.customProviders?.[0]).toMatchObject({
      name: "Attic",
      apiKey: "sk-test-box"
    });
    expect(storedGlobal()).not.toContain("sk-test");

    await patch({ patch: { openRouterApiKey: null, providerApiKeys: { zai: null } } });
    expect(ctx.settings.openRouterApiKey).toBe("");
    expect(ctx.settings.providerApiKeys).toEqual({});
  });

  it("writes the default slot under its flat names too, and can empty its address", async () => {
    const { ctx, client } = setup();
    await client()({ patch: { customProviderBaseUrl: "" } });
    expect(ctx.settings.customProviders?.[0]).toMatchObject({ baseUrl: "", name: "Box" });
    expect(ctx.settings.customProviderBaseUrl).toBe("");
  });

  it.each([
    ["an unknown key", { tokenCounts: true }, /Unknown setting/],
    ["a credential-store key", { "providerApiKey:zai": "x" }, /Unknown setting/],
    ["a replaced slot list", { customProviders: [] }, /by slot id/],
    ["a replaced model list", { enabledModels: [] }, /by provider and model/],
    ["a wrong type", { showTokenCounts: "no" }, /wrong type/],
    ["an unknown slot field", { customProviders: { lab: { url: "x" } } }, /not a field/]
  ])("refuses %s and changes nothing", async (_name, patch, message) => {
    const { ctx, client, storedGlobal } = setup();
    const before = storedGlobal();
    const settings = ctx.settings;
    await expect(client()({ patch: { themeId: "dark", ...patch } })).rejects.toThrow(message);
    expect(ctx.settings).toBe(settings);
    expect(storedGlobal()).toBe(before);
  });

  it("stores a project's key for that project alone", async () => {
    const { ctx, deps, project, client } = setup();
    const scope = { workspaceRoot: project, scope: "project" as const };
    await client()({ patch: { mcpEnabled: false }, ...scope });
    expect(deps.getSettings!(scope).mcpEnabled).toBe(false);
    expect(ctx.settings.mcpEnabled).toBe(true);
  });
});
