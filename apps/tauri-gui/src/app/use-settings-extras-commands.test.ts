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

    await expect(result.current.loadSkillHookApprovals()).resolves.toEqual([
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

    await expect(result.current.revokeSkillHookApproval("format-guard")).resolves.toBe(true);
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

    await expect(result.current.loadSkillHookApprovals()).rejects.toThrow(/not available/);
    await expect(result.current.revokeSkillHookApproval("x")).rejects.toThrow(/not available/);
  });
});

describe("useSettingsExtrasCommands project hooks", () => {
  it("reads the imported Claude hooks block tolerantly", async () => {
    const { store, executeRaw } = storeReturning({
      kind: "ok",
      id: "4",
      result: {
        path: "/ws/.mokun/hooks.json",
        json: "{}",
        trust: { state: "trusted", hooksHash: HASH },
        imported: {
          sources: ["/Users/me/.claude/settings.json", 7],
          json: "{}",
          trust: { state: "untrusted", hooksHash: HASH },
          skipped: [{ event: "PreToolUse", what: "Task" }, { event: "PermissionRequest" }, 7]
        }
      }
    });
    const { result } = renderHook(() => useSettingsExtrasCommands(store));

    await expect(result.current.loadProjectHooks()).resolves.toEqual({
      path: "/ws/.mokun/hooks.json",
      json: "{}",
      trust: { state: "trusted", hooksHash: HASH },
      imported: {
        sources: ["/Users/me/.claude/settings.json"],
        json: "{}",
        trust: { state: "untrusted", hooksHash: HASH },
        skipped: ["PreToolUse (Task)", "PermissionRequest"]
      }
    });
    expect(executeRaw).toHaveBeenCalledWith("getProjectHooks", undefined);
  });

  it("drops a malformed imported block and keeps the payload", async () => {
    const { store } = storeReturning({
      kind: "ok",
      id: "5",
      result: { path: "p", json: "{}", imported: "oops" }
    });
    const { result } = renderHook(() => useSettingsExtrasCommands(store));
    await expect(result.current.loadProjectHooks()).resolves.toEqual({ path: "p", json: "{}" });
  });

  it("approves through trustImportedHooks with the shown hash and surfaces the error", async () => {
    const { store, executeRaw } = storeReturning({
      kind: "ok",
      id: "6",
      result: {
        path: "p",
        json: "{}",
        imported: { sources: ["s"], json: "{}", trust: { state: "trusted", hooksHash: HASH } }
      }
    });
    const { result } = renderHook(() => useSettingsExtrasCommands(store));
    const payload = await result.current.trustImportedHooks(HASH);
    expect(payload.imported?.trust?.state).toBe("trusted");
    expect(executeRaw).toHaveBeenCalledWith("trustImportedHooks", { hooksHash: HASH });

    const failing = storeReturning({
      kind: "envelopeError",
      id: "7",
      code: -32000,
      message: "The imported hooks changed since they were shown — review them again."
    });
    const { result: failingResult } = renderHook(() => useSettingsExtrasCommands(failing.store));
    await expect(failingResult.current.trustImportedHooks(HASH)).rejects.toThrow(
      /review them again/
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
