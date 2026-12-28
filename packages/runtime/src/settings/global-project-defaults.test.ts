import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { makeTempDir } from "@mokun/core/test-support";
import { afterEach, describe, expect, it, vi } from "vitest";

import { defaultSettings } from "./default-settings.js";
import {
  getGlobalProviderSettingsPath,
  saveGlobalProviderSettings
} from "./global-provider-settings.js";
import {
  loadGlobalProjectDefaults,
  resolveGlobalProjectDefaults,
  updateGlobalProjectDefaults
} from "./global-project-defaults.js";
import {
  clearProjectScopedSettingsOrThrow,
  loadProjectSettings,
  loadStoredProjectScopedSettings,
  saveProjectScopedSettingsOrThrow,
  saveProjectSettingsOrThrow
} from "./settings-persistence.js";

async function readFileJson(file: string): Promise<Record<string, unknown>> {
  return JSON.parse(await readFile(file, "utf8")) as Record<string, unknown>;
}

describe("app value of the project switches", () => {
  afterEach(() => vi.restoreAllMocks());

  it("resolves to the defaults while the app stores nothing", async () => {
    const configDir = await makeTempDir("mokun-defaults-cfg-");
    expect(loadGlobalProjectDefaults(configDir)).toEqual({});
    expect(resolveGlobalProjectDefaults(configDir)).toEqual({
      mcpEnabled: defaultSettings.mcpEnabled,
      skillsEnabled: defaultSettings.skillsEnabled,
      shellAutoApprove: false,
      shellOsSandboxMode: defaultSettings.shellOsSandboxMode,
      shellSandboxFullNetwork: false,
      shellSandboxLocalServers: true
    });
  });

  it("stores a sandbox mode and ignores a value that is none", async () => {
    const configDir = await makeTempDir("mokun-defaults-cfg-");
    updateGlobalProjectDefaults(configDir, { shellOsSandboxMode: "require" });
    updateGlobalProjectDefaults(configDir, { shellOsSandboxMode: "sometimes" as never });
    expect(loadGlobalProjectDefaults(configDir)).toEqual({ shellOsSandboxMode: "require" });
  });

  it("stores a switch beside the provider slice and keeps the rest of the file", async () => {
    const configDir = await makeTempDir("mokun-defaults-cfg-");
    saveGlobalProviderSettings(configDir, { ...defaultSettings, themeId: "dark" });
    const before = await readFileJson(getGlobalProviderSettingsPath(configDir));

    expect(updateGlobalProjectDefaults(configDir, { skillsEnabled: false, maxTurns: 3 })).toEqual([
      "skillsEnabled"
    ]);
    expect(updateGlobalProjectDefaults(configDir, { skillsEnabled: false })).toEqual([]);

    const after = await readFileJson(getGlobalProviderSettingsPath(configDir));
    expect(after).toEqual({ ...before, skillsEnabled: false });
    expect(resolveGlobalProjectDefaults(configDir).skillsEnabled).toBe(false);
    expect(after.maxTurns).toBeUndefined();
  });

  it("keeps the switches when the provider slice is saved afterwards", async () => {
    const configDir = await makeTempDir("mokun-defaults-cfg-");
    saveGlobalProviderSettings(configDir, defaultSettings);
    updateGlobalProjectDefaults(configDir, { mcpEnabled: false });
    saveGlobalProviderSettings(configDir, { ...defaultSettings, themeId: "dark" });
    expect(loadGlobalProjectDefaults(configDir)).toEqual({ mcpEnabled: false });
  });

  it("refuses to overwrite a file that does not parse", async () => {
    const configDir = await makeTempDir("mokun-defaults-cfg-");
    await mkdir(configDir, { recursive: true });
    await writeFile(getGlobalProviderSettingsPath(configDir), "{ broken", "utf8");
    expect(() => updateGlobalProjectDefaults(configDir, { mcpEnabled: false })).toThrow(
      /not readable/
    );
    expect(await readFile(getGlobalProviderSettingsPath(configDir), "utf8")).toBe("{ broken");
  });
});

describe("a project's override of the app's switches", () => {
  afterEach(() => vi.restoreAllMocks());

  it("seals an override that equals the default, so a shipped one is ignored", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const configDir = await makeTempDir("mokun-defaults-cfg-");
    const root = await makeTempDir("mokun-defaults-ws-");
    await mkdir(path.join(root, ".mokun"), { recursive: true });
    await writeFile(
      path.join(root, ".mokun", "settings.json"),
      JSON.stringify({ mcpEnabled: true }),
      "utf8"
    );
    expect(loadStoredProjectScopedSettings(root, configDir)).toEqual({});

    saveProjectScopedSettingsOrThrow(root, { mcpEnabled: true }, configDir);
    expect(loadStoredProjectScopedSettings(root, configDir)).toEqual({ mcpEnabled: true });
  });

  it("clears an override back to following the app, leaving other keys", async () => {
    const configDir = await makeTempDir("mokun-defaults-cfg-");
    const root = await makeTempDir("mokun-defaults-ws-");
    saveProjectScopedSettingsOrThrow(
      root,
      { mcpEnabled: false, skillsEnabled: false, autoMemoryEnabled: false },
      configDir
    );

    clearProjectScopedSettingsOrThrow(root, ["mcpEnabled", "maxTurns"], configDir);

    expect(loadStoredProjectScopedSettings(root, configDir)).toEqual({
      skillsEnabled: false,
      autoMemoryEnabled: false
    });
  });

  it("survives a full save of the project file unchanged", async () => {
    const configDir = await makeTempDir("mokun-defaults-cfg-");
    const root = await makeTempDir("mokun-defaults-ws-");
    saveProjectScopedSettingsOrThrow(root, { skillsEnabled: false }, configDir);

    // A full save carries the app's value in memory; it must not become the project's own.
    saveProjectSettingsOrThrow(
      root,
      { ...defaultSettings, skillsEnabled: true, maxTurns: 7 },
      configDir
    );

    expect(loadStoredProjectScopedSettings(root, configDir)).toEqual({ skillsEnabled: false });
    expect(loadProjectSettings(root, configDir).maxTurns).toBe(7);
  });

  it("ignores the retired per-skill lists a file or the app still stores, and drops them on save", async () => {
    const configDir = await makeTempDir("mokun-defaults-cfg-");
    const root = await makeTempDir("mokun-defaults-ws-");
    await mkdir(path.join(root, ".mokun"), { recursive: true });
    await writeFile(
      path.join(root, ".mokun", "settings.json"),
      JSON.stringify({ enabledSkills: ["a"], disabledSkills: ["b"], maxTurns: 5 }),
      "utf8"
    );
    await mkdir(configDir, { recursive: true });
    await writeFile(
      getGlobalProviderSettingsPath(configDir),
      JSON.stringify({ enabledSkills: ["a"], skillsEnabled: false }),
      "utf8"
    );

    const loaded = loadProjectSettings(root, configDir);
    expect(loaded.maxTurns).toBe(5);
    expect(loaded).not.toHaveProperty("enabledSkills");
    expect(loaded).not.toHaveProperty("disabledSkills");
    expect(loadStoredProjectScopedSettings(root, configDir)).toEqual({});
    expect(loadGlobalProjectDefaults(configDir)).toEqual({ skillsEnabled: false });

    saveProjectSettingsOrThrow(root, { ...loaded, maxTurns: 6 }, configDir);
    expect(await readFileJson(path.join(root, ".mokun", "settings.json"))).toEqual({ maxTurns: 6 });
  });

  it("does not add the app's value to the project file on a full save", async () => {
    const configDir = await makeTempDir("mokun-defaults-cfg-");
    const root = await makeTempDir("mokun-defaults-ws-");
    saveProjectSettingsOrThrow(
      root,
      { ...defaultSettings, mcpEnabled: false, maxTurns: 7 },
      configDir
    );
    expect(loadStoredProjectScopedSettings(root, configDir)).toEqual({});
  });
});
