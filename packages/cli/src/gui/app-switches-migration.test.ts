// The switches a process root's file held move to the app without losing a value.
import fs from "node:fs";
import path from "node:path";
import { makeTempDirSync } from "@mokun/core/test-support";
import {
  defaultSettings,
  loadGlobalProjectDefaults,
  saveProjectScopedSettingsOrThrow,
  workspaceTrustKey
} from "@mokun/runtime";
import { describe, expect, it, vi } from "vitest";

import { migrateAppSwitches } from "./app-switches-migration.js";

function boot(isChatMode: boolean) {
  const base = makeTempDirSync("mokun-switch-migration-");
  const configDir = path.join(base, "config");
  const workspaceRoot = path.join(configDir, isChatMode ? "Chat Workspace" : "code");
  fs.mkdirSync(path.join(workspaceRoot, ".mokun"), { recursive: true });
  const file = path.join(workspaceRoot, ".mokun", "settings.json");
  const stored = (): Record<string, unknown> => JSON.parse(fs.readFileSync(file, "utf8"));
  const marked = (): boolean => {
    try {
      const marker = JSON.parse(
        fs.readFileSync(path.join(configDir, "app-switches-migration.json"), "utf8")
      );
      return marker.roots?.[workspaceTrustKey(workspaceRoot)] === true;
    } catch {
      return false;
    }
  };
  return {
    host: { configDir, workspaceRoot, isChatMode },
    configDir,
    workspaceRoot,
    file,
    stored,
    marked
  };
}

const quiet = () => vi.spyOn(console, "warn").mockImplementation(() => undefined);

describe("migrateAppSwitches keeps what it cannot verify", () => {
  it("leaves a deviating value without a seal in the file, seeds nothing, and does not mark the root", () => {
    const t = boot(true);
    fs.writeFileSync(t.file, JSON.stringify({ mcpEnabled: false, autoMemoryEnabled: false }));
    migrateAppSwitches(t.host);
    expect(t.stored().mcpEnabled).toBe(false);
    expect(loadGlobalProjectDefaults(t.configDir).mcpEnabled).toBeUndefined();
    expect(t.marked()).toBe(false);
  });

  it("does not trust a seal store it cannot read, and deletes nothing", () => {
    const t = boot(true);
    saveProjectScopedSettingsOrThrow(t.workspaceRoot, { mcpEnabled: false }, t.configDir);
    fs.writeFileSync(path.join(t.configDir, "project-settings-seal.json"), "{ not json");
    const warn = quiet();
    migrateAppSwitches(t.host);
    warn.mockRestore();
    expect(t.stored().mcpEnabled).toBe(false);
    expect(t.marked()).toBe(false);
  });

  it("moves a sealed value of the shared space to the app and drops it from the file", () => {
    const t = boot(true);
    saveProjectScopedSettingsOrThrow(
      t.workspaceRoot,
      { mcpEnabled: false, skillsEnabled: !defaultSettings.skillsEnabled },
      t.configDir
    );
    migrateAppSwitches(t.host);
    expect(loadGlobalProjectDefaults(t.configDir).mcpEnabled).toBe(false);
    expect("mcpEnabled" in t.stored()).toBe(false);
    expect(t.marked()).toBe(true);
  });

  it("honours a stored value equal to the default, as the old load did, and migrates the root", () => {
    const t = boot(true);
    fs.writeFileSync(
      t.file,
      JSON.stringify({
        mcpEnabled: defaultSettings.mcpEnabled,
        skillsEnabled: defaultSettings.skillsEnabled
      })
    );
    migrateAppSwitches(t.host);
    expect(t.marked()).toBe(true);
    expect("skillsEnabled" in t.stored()).toBe(false);
  });

  it("keeps a code workspace's sealed deviation as its override and drops a stored default", () => {
    const t = boot(false);
    saveProjectScopedSettingsOrThrow(t.workspaceRoot, { mcpEnabled: false }, t.configDir);
    const withDefault = { ...t.stored(), skillsEnabled: defaultSettings.skillsEnabled };
    fs.writeFileSync(t.file, JSON.stringify(withDefault));
    migrateAppSwitches(t.host);
    expect(t.stored().mcpEnabled).toBe(false);
    expect("skillsEnabled" in t.stored()).toBe(false);
    expect(t.marked()).toBe(true);
  });
});
