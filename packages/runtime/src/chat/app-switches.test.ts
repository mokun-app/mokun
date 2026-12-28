// The app's switches: one value for every runtime, a project's override on top.
import fs from "node:fs";
import path from "node:path";
import { makeTempDirSync } from "@mokun/core/test-support";
import { type AppSettings } from "../settings/app-settings.js";
import { defaultSettings } from "../settings/default-settings.js";
import { loadGlobalProjectDefaults } from "../settings/global-project-defaults.js";
import { describe, expect, it, vi } from "vitest";

import {
  adoptAppSwitches,
  clearSwitchOverrides,
  storeSwitches,
  switchesOf
} from "./app-switches.js";
import { persistProjectSettingsFor } from "./project-settings.js";

function runtime(configDir: string, workspaceRoot: string, isChatMode: boolean) {
  return {
    configDir,
    workspaceRoot,
    isChatMode,
    settings: { ...defaultSettings } as AppSettings,
    persistProjectSettingsOrThrow: () => undefined,
    mcpStacks: { reloadAll: vi.fn(async () => undefined), reload: vi.fn(async () => undefined) },
    applySkillFilter: vi.fn(),
    bumpSkillsVersion: vi.fn()
  };
}

function boot() {
  const base = makeTempDirSync("mokun-app-switches-");
  const configDir = path.join(base, "config");
  const chatRoot = path.join(configDir, "Chat Workspace");
  const codeRoot = path.join(base, "code");
  const project = path.join(configDir, "Chat Projects", "Projects", "alpha");
  for (const dir of [chatRoot, codeRoot, project]) fs.mkdirSync(dir, { recursive: true });
  return {
    chat: runtime(configDir, chatRoot, true),
    code: runtime(configDir, codeRoot, false),
    configDir,
    project
  };
}

describe("storeSwitches", () => {
  it("writes the app value, which a second runtime adopts and applies", () => {
    const { chat, code, configDir } = boot();
    storeSwitches(chat as never, "global", undefined, { skillsEnabled: false });

    expect(loadGlobalProjectDefaults(configDir)).toMatchObject({ skillsEnabled: false });
    expect(chat.applySkillFilter).toHaveBeenCalled();
    expect(chat.bumpSkillsVersion).toHaveBeenCalled();

    adoptAppSwitches(code as never);
    expect(code.settings.skillsEnabled).toBe(false);
    expect(code.applySkillFilter).toHaveBeenCalledTimes(1);
    adoptAppSwitches(code as never);
    expect(code.applySkillFilter).toHaveBeenCalledTimes(1);
  });

  it("stores a project override apart from the app value and clears it again", () => {
    const { chat, project } = boot();
    storeSwitches(chat as never, "global", undefined, { mcpEnabled: false });
    storeSwitches(chat as never, "project", project, { mcpEnabled: true });

    expect(switchesOf(chat as never, project).mcpEnabled).toEqual({
      value: true,
      origin: "project"
    });
    expect(switchesOf(chat as never, undefined).mcpEnabled).toEqual({
      value: false,
      origin: "global"
    });

    clearSwitchOverrides(chat as never, project, ["mcpEnabled"]);
    expect(switchesOf(chat as never, project).mcpEnabled).toEqual({
      value: false,
      origin: "global"
    });
  });

  it("lets a code workspace deviate and follow the app otherwise", () => {
    const { code } = boot();
    storeSwitches(code as never, "global", undefined, { skillsEnabled: true });
    expect(switchesOf(code as never, code.workspaceRoot).skillsEnabled.origin).toBe("global");
    storeSwitches(code as never, "project", code.workspaceRoot, { skillsEnabled: false });
    expect(switchesOf(code as never, code.workspaceRoot).skillsEnabled).toEqual({
      value: false,
      origin: "project"
    });
  });

  it("lets a code project choose its own sandbox, and keeps the choice the app's in chat projects", () => {
    const { chat, code, project } = boot();
    storeSwitches(code as never, "project", code.workspaceRoot, { shellOsSandboxMode: "require" });
    expect(switchesOf(code as never, code.workspaceRoot).shellOsSandboxMode).toEqual({
      value: "require",
      origin: "project"
    });

    storeSwitches(chat as never, "project", project, { shellOsSandboxMode: "off" });
    expect(switchesOf(chat as never, project).shellOsSandboxMode).toEqual({
      value: defaultSettings.shellOsSandboxMode,
      origin: "global"
    });
  });

  it("says which memory switches a chat project decides itself, and lets go of them", () => {
    const { chat, code, project } = boot();
    persistProjectSettingsFor(chat as never, project, { autoMemoryEnabled: false });
    const origins = switchesOf(chat as never, project);
    expect(origins.autoMemoryEnabled).toEqual({ value: false, origin: "project" });
    expect(origins.projectKnowledgeEnabled?.origin).toBe("global");
    expect(switchesOf(code as never, code.workspaceRoot).autoMemoryEnabled).toBeUndefined();

    expect(clearSwitchOverrides(chat as never, project, ["autoMemoryEnabled"])).toEqual([
      "autoMemoryEnabled"
    ]);
    expect(switchesOf(chat as never, project).autoMemoryEnabled?.origin).toBe("global");
  });

  it("refuses a project override with no project named", () => {
    const { chat } = boot();
    expect(() =>
      storeSwitches(chat as never, "project", undefined, { mcpEnabled: true })
    ).toThrow();
  });
});
