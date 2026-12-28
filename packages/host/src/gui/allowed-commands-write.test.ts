// The shell allowlist from a client's write to the next start and to another runtime's windows.
import { describe, expect, it, vi } from "vitest";

import {
  defaultSettings,
  loadAllowedCommands,
  loadGlobalProjectDefaults,
  loadShippedEverywhere,
  updateAllowedCommands,
  type AppSettings
} from "@mokun/runtime";

import { settingsIpcDeps } from "./ipc-deps-settings.js";
import { createSettingsUpdater } from "./settings-apply.js";
import { permissionDeps } from "./wire-agent-controller-deps.js";
import { createSessionHostFixture, GatedGateway } from "./test-support/session-host-fixture.js";

function setup() {
  const { ctx } = createSessionHostFixture(new GatedGateway(() => ({ content: "ok" })));
  ctx.settings = { ...ctx.settings, projectKnowledgeEnabled: false };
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
  return { ctx, deps: settingsIpcDeps(host, createSettingsUpdater(host)) };
}

const without = (prefix: string) => (list: string[]) => list.filter((entry) => entry !== prefix);

describe("the shell allowlist", () => {
  it("does not get a removed shipped command back at the next start", async () => {
    const { ctx, deps } = setup();
    await deps.changeSettings!(
      (current) => ({ ...current, allowedCommands: without("cat")(current.allowedCommands) }),
      { replaceAllowedCommands: true }
    );
    await deps.changeSettings!((current) => ({ ...current, maxTurns: 7 }));
    expect(loadAllowedCommands(ctx.configDir)).toEqual(
      without("cat")(defaultSettings.allowedCommands)
    );
  });

  it("follows what another runtime stored, and a write here does not undo it", async () => {
    const { ctx, deps } = setup();
    const held = loadAllowedCommands(ctx.configDir);
    updateAllowedCommands(ctx.configDir, held, [...without("cat")(held), "make lint"]);
    expect(deps.getSettings!().allowedCommands).toEqual([...without("cat")(held), "make lint"]);
    await deps.changeSettings!((current) => ({
      ...current,
      allowedCommands: [...current.allowedCommands, "npm test"]
    }));
    expect(loadAllowedCommands(ctx.configDir)).toEqual([
      ...without("cat")(held),
      "make lint",
      "npm test"
    ]);
  });

  it("goes back to the shipped list on a reset", async () => {
    const { ctx, deps } = setup();
    const held = loadAllowedCommands(ctx.configDir);
    updateAllowedCommands(ctx.configDir, held, [...without("cat")(held), "make lint"]);
    deps.allowShippedEverywhere!(["ls"]);
    deps.getSettings!();
    await deps.resetSettings!();
    expect(loadAllowedCommands(ctx.configDir)).toEqual(defaultSettings.allowedCommands);
    expect(loadShippedEverywhere(ctx.configDir)).toEqual([]);
  });
});

describe("running every command without asking", () => {
  const on = (current: AppSettings): AppSettings => ({ ...current, shellAutoApprove: true });
  const stored = (configDir: string) => loadGlobalProjectDefaults(configDir).shellAutoApprove;

  it("counts for every project once the app is named", async () => {
    const { ctx, deps } = setup();
    await deps.patchSettings!(on, { scope: "global" });
    expect(stored(ctx.configDir)).toBe(true);
    expect(deps.getSettings!({ scope: "project", workspaceRoot: ctx.workspaceRoot })).toMatchObject(
      { shellAutoApprove: true }
    );
  });

  it("is not switched on by a whole object that names no scope", async () => {
    const { ctx, deps } = setup();
    await deps.updateSettings!({ ...on(ctx.settings), maxTurns: 9 });
    expect(ctx.settings.maxTurns).toBe(9);
    expect(stored(ctx.configDir)).toBeUndefined();
    expect(ctx.settings.shellAutoApprove).toBe(false);
  });

  it("stays with the project it was set for, and a reset ends it there", async () => {
    const { ctx, deps } = setup();
    const project = { scope: "project", workspaceRoot: ctx.workspaceRoot } as const;
    await deps.patchSettings!(on, project);
    expect(deps.getSettings!(project).shellAutoApprove).toBe(true);
    expect(deps.getSettings!({ scope: "global" }).shellAutoApprove).toBe(false);
    await deps.resetSettings!();
    expect(deps.getSettings!(project).shellAutoApprove).toBe(false);
  });

  it("can be off in one project while the app has it on", async () => {
    const { ctx, deps } = setup();
    const project = { scope: "project", workspaceRoot: ctx.workspaceRoot } as const;
    await deps.patchSettings!(on, { scope: "global" });
    await deps.patchSettings!((current) => ({ ...current, shellAutoApprove: false }), project);
    expect(deps.getSettings!(project).shellAutoApprove).toBe(false);
    expect(deps.getSettings!({ scope: "global" }).shellAutoApprove).toBe(true);
  });

  it("reaches the question a command raises, and so does a shipped command allowed everywhere", async () => {
    const { ctx, deps } = setup();
    const [scope] = ctx.sessionHost.liveScopes();
    const asked = () => permissionDeps(ctx, scope!, ctx.workspaceRoot).getPermissionAskContext!();
    expect(asked()).toMatchObject({ shellAutoApprove: false, shippedEverywhere: [] });
    deps.allowShippedEverywhere!(["cat"]);
    await deps.patchSettings!(on, { scope: "project", workspaceRoot: ctx.workspaceRoot });
    expect(asked()).toMatchObject({ shellAutoApprove: true, shippedEverywhere: ["cat"] });
  });
});
