// The shell allowlist from a client's write to the next start and to another runtime's windows.
import { describe, expect, it, vi } from "vitest";

import { defaultSettings, loadAllowedCommands, updateAllowedCommands } from "@mokun/runtime";

import { settingsIpcDeps } from "./ipc-deps-settings.js";
import { createSettingsUpdater } from "./settings-apply.js";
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
    deps.getSettings!();
    await deps.resetSettings!();
    expect(loadAllowedCommands(ctx.configDir)).toEqual(defaultSettings.allowedCommands);
  });
});
