// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import type { ChatStore } from "../application/chat-store.js";
import { useSettingsExtrasCommands } from "./use-settings-extras-commands.js";

const HASH = `sha256:${"f".repeat(64)}`;

function storeReturning(outcome: unknown): {
  store: ChatStore;
  executeRaw: ReturnType<typeof vi.fn>;
} {
  const executeRaw = vi.fn().mockResolvedValue(outcome);
  return { store: { executeRaw } as unknown as ChatStore, executeRaw };
}

describe("useSettingsExtrasCommands skill-hook approvals", () => {
  it("lists through listSkillHookTrust and reads the approval rows", async () => {
    const { store, executeRaw } = storeReturning({
      kind: "ok",
      id: "1",
      result: [{ skillId: "format-guard", trustHash: HASH, sourceDir: "/ws/skills/format-guard" }]
    });
    const { result } = renderHook(() => useSettingsExtrasCommands(store));

    await expect(result.current.projectHooks.loadSkillApprovals()).resolves.toEqual([
      { skillId: "format-guard", trustHash: HASH, sourceDir: "/ws/skills/format-guard" }
    ]);
    expect(executeRaw).toHaveBeenCalledWith("listSkillHookTrust", undefined);
  });

  it("revokes through revokeSkillHookTrust with the skillId", async () => {
    const { store, executeRaw } = storeReturning({
      kind: "ok",
      id: "2",
      result: { revoked: true }
    });
    const { result } = renderHook(() => useSettingsExtrasCommands(store));

    await expect(result.current.projectHooks.revokeSkillApproval("format-guard")).resolves.toBe(
      true
    );
    expect(executeRaw).toHaveBeenCalledWith("revokeSkillHookTrust", { skillId: "format-guard" });
  });

  it("surfaces the runtime error message", async () => {
    const { store } = storeReturning({
      kind: "envelopeError",
      id: "3",
      code: -32000,
      message: "Skill hooks are not available in this runtime"
    });
    const { result } = renderHook(() => useSettingsExtrasCommands(store));

    await expect(result.current.projectHooks.loadSkillApprovals()).rejects.toThrow(/not available/);
    await expect(result.current.projectHooks.revokeSkillApproval("x")).rejects.toThrow(
      /not available/
    );
  });
});

describe("useSettingsExtrasCommands project hooks", () => {
  it("allows a source as shown and switches one hook or all", async () => {
    const { store, executeRaw } = storeReturning({
      kind: "ok",
      id: "4",
      result: { path: "p", json: "{}", enabled: false }
    });
    const { result } = renderHook(() => useSettingsExtrasCommands(store));
    expect((await result.current.projectHooks.allow("project", HASH)).enabled).toBe(false);
    await result.current.projectHooks.turn("h1", false);
    await result.current.projectHooks.turn(null, true);
    expect(executeRaw.mock.calls).toEqual([
      ["trustHookSource", { sourceId: "project", hash: HASH }],
      ["switchProjectHook", { hookId: "h1", on: false }],
      ["switchProjectHook", { on: true }]
    ]);
  });

  it("surfaces why the runtime refused", async () => {
    const { store } = storeReturning({
      kind: "envelopeError",
      id: "7",
      code: -32000,
      message: "These hooks changed since they were shown — look at them again."
    });
    const { result } = renderHook(() => useSettingsExtrasCommands(store));
    await expect(result.current.projectHooks.allow("project", HASH)).rejects.toThrow(
      /look at them/
    );
  });
});

describe("useSettingsExtrasCommands permission rules", () => {
  it("reads getPermissionRules tolerantly", async () => {
    const { store, executeRaw } = storeReturning({
      kind: "ok",
      id: "10",
      result: {
        files: [{ path: "/cfg/permissions.json", source: "user", exists: true }],
        rules: [{ raw: "Bash(npm test:*)", decision: "allow", source: "user" }]
      }
    });
    const { result } = renderHook(() => useSettingsExtrasCommands(store));

    await expect(result.current.loadPermissionRules()).resolves.toEqual({
      files: [{ path: "/cfg/permissions.json", source: "user", exists: true }],
      editableLayers: [],
      rules: [{ raw: "Bash(npm test:*)", decision: "allow", source: "user" }],
      ignoredAllowRules: [],
      errors: []
    });
    expect(executeRaw).toHaveBeenCalledWith("getPermissionRules", undefined);
  });

  it("surfaces the runtime error message", async () => {
    const { store } = storeReturning({
      kind: "envelopeError",
      id: "11",
      code: -32000,
      message: "Permission rules are not available in this runtime"
    });
    const { result } = renderHook(() => useSettingsExtrasCommands(store));
    await expect(result.current.loadPermissionRules()).rejects.toThrow(/not available/);
  });

  it("adds and removes a rule through the runtime and surfaces its refusal", async () => {
    const { store, executeRaw } = storeReturning({
      kind: "ok",
      id: "12",
      result: { rules: [{ raw: "Bash(rm:*)", decision: "deny", source: "user" }] }
    });
    const { result } = renderHook(() => useSettingsExtrasCommands(store));
    const view = await result.current.editPermissionRule("add", "user", "deny", "Bash(rm:*)");
    expect(view.rules).toEqual([{ raw: "Bash(rm:*)", decision: "deny", source: "user" }]);
    expect(executeRaw).toHaveBeenCalledWith("addPermissionRule", {
      layer: "user",
      decision: "deny",
      rule: "Bash(rm:*)"
    });
    await result.current.editPermissionRule("remove", "local", "ask", "Edit");
    expect(executeRaw).toHaveBeenLastCalledWith("removePermissionRule", {
      layer: "local",
      decision: "ask",
      rule: "Edit"
    });

    const refused = storeReturning({
      kind: "envelopeError",
      id: "13",
      code: -32000,
      message: 'Not a valid permission rule: "Bash("'
    });
    const { result: refusedHook } = renderHook(() => useSettingsExtrasCommands(refused.store));
    await expect(
      refusedHook.current.editPermissionRule("add", "user", "deny", "Bash(")
    ).rejects.toThrow(/Not a valid permission rule/);
  });
});

describe("useSettingsExtrasCommands settings import", () => {
  const current = { provider: "openrouter", defaultModel: "m1", themeId: "light" };

  function importing(read: unknown) {
    const command = vi.fn(async (method: string) =>
      method === "getSettings" ? read : { kind: "done", result: { success: true } }
    );
    const { result } = renderHook(() =>
      useSettingsExtrasCommands({ command } as unknown as ChatStore)
    );
    return { command, importSettings: result.current.importSettings };
  }

  it("lays the file's keys over the current settings", async () => {
    const { command, importSettings } = importing({ kind: "done", result: current });
    await importSettings({ themeId: "dark" });
    expect(command).toHaveBeenLastCalledWith("updateSettings", {
      settings: { ...current, themeId: "dark" },
      replaceAllowedCommands: true
    });
  });

  it("saves nothing when the current settings cannot be read", async () => {
    const { command, importSettings } = importing({
      kind: "refused",
      reason: "not connected",
      unknown: true
    });
    await expect(importSettings({ themeId: "dark" })).rejects.toThrow("not connected");
    expect(command).toHaveBeenCalledTimes(1);
  });
});
