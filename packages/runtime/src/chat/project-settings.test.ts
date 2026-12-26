// A chat runtime serves several projects: the project-scoped settings resolve
// per project root, inherit from the process root until the project stores one.
import fs from "node:fs";
import path from "node:path";
import { type AppSettings } from "../settings/app-settings.js";
import { defaultSettings } from "../settings/default-settings.js";
import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it, vi } from "vitest";

import {
  clearProjectSettingsFor,
  persistProjectSettingsFor,
  projectSwitchOverrides,
  projectSettingsFor,
  type ProjectSettingsHost
} from "./project-settings.js";

function boot(settings: Partial<AppSettings> = {}) {
  const base = makeTempDirSync("mokun-project-settings-");
  const configDir = path.join(base, "config");
  const chatWorkspace = path.join(configDir, "Chat Workspace");
  const projectA = path.join(configDir, "Chat Projects", "Projects", "alpha");
  const projectB = path.join(configDir, "Chat Projects", "Projects", "beta");
  for (const dir of [chatWorkspace, projectA, projectB]) fs.mkdirSync(dir, { recursive: true });
  const saved: AppSettings[] = [];
  const ctx = {
    configDir,
    workspaceRoot: chatWorkspace,
    isChatMode: true,
    settings: { ...defaultSettings, ...settings } as AppSettings,
    persistProjectSettingsOrThrow: (next: AppSettings) => void saved.push(next)
  };
  return { ctx, chatWorkspace, projectA, projectB, saved };
}

const settingsFile = (root: string): string => path.join(root, ".mokun", "settings.json");

describe("projectSettingsFor", () => {
  it("returns ctx.settings itself for the process root, unknown folders and code mode", () => {
    const { ctx, chatWorkspace } = boot();
    expect(projectSettingsFor(ctx, chatWorkspace)).toBe(ctx.settings);
    expect(projectSettingsFor(ctx, undefined)).toBe(ctx.settings);
    expect(projectSettingsFor(ctx, path.join(ctx.configDir, "elsewhere"))).toBe(ctx.settings);
    const code: ProjectSettingsHost = { ...ctx, isChatMode: false };
    expect(
      projectSettingsFor(code, path.join(ctx.configDir, "Chat Projects", "Projects", "x"))
    ).toBe(ctx.settings);
  });

  it("inherits the process values until the project stores a key, then overrides only that key", () => {
    const { ctx, projectA } = boot({ mcpEnabled: false, autoMemoryEnabled: false });
    expect(projectSettingsFor(ctx, projectA)).toMatchObject({
      mcpEnabled: false,
      autoMemoryEnabled: false
    });

    persistProjectSettingsFor(ctx, projectA, { mcpEnabled: true });
    const effective = projectSettingsFor(ctx, projectA);
    expect(effective.mcpEnabled).toBe(true);
    expect(effective.autoMemoryEnabled).toBe(false);
    expect(ctx.settings.mcpEnabled).toBe(false);
  });

  it("keeps the app-wide keys of the process even when a project file names them", () => {
    const { ctx, projectA } = boot({ maxTurns: 40 });
    fs.mkdirSync(path.dirname(settingsFile(projectA)), { recursive: true });
    fs.writeFileSync(settingsFile(projectA), JSON.stringify({ maxTurns: 3, themeId: "light" }));
    expect(projectSettingsFor(ctx, projectA).maxTurns).toBe(40);
    expect(projectSettingsFor(ctx, projectA).themeId).toBe(ctx.settings.themeId);
  });

  it("caches per root and refreshes after our own write, an external edit and a process change", () => {
    const { ctx, projectA, projectB } = boot();
    const first = projectSettingsFor(ctx, projectA);
    expect(projectSettingsFor(ctx, projectA)).toBe(first);
    expect(projectSettingsFor(ctx, projectB)).not.toBe(first);

    persistProjectSettingsFor(ctx, projectA, { projectKnowledgeEnabled: false });
    const written = projectSettingsFor(ctx, projectA);
    expect(written).not.toBe(first);
    expect(written.projectKnowledgeEnabled).toBe(false);

    // An edit from outside (another runtime, the user) changes the file's stamp.
    fs.writeFileSync(
      settingsFile(projectA),
      JSON.stringify({ projectKnowledgeEnabled: true, projectRerankerEnabled: false })
    );
    const external = projectSettingsFor(ctx, projectA);
    expect(external.projectKnowledgeEnabled).toBe(true);
    expect(external.projectRerankerEnabled).toBe(false);

    ctx.settings = { ...ctx.settings, autoMemoryEnabled: false };
    expect(projectSettingsFor(ctx, projectA).autoMemoryEnabled).toBe(false);
  });

  it("lets the process root deviate from the app's switches in its own file, and only those", () => {
    const { ctx, chatWorkspace, projectA } = boot({
      skillsEnabled: true,
      autoMemoryEnabled: false
    });
    persistProjectSettingsFor(ctx, chatWorkspace, {
      skillsEnabled: false,
      autoMemoryEnabled: true
    });

    const effective = projectSettingsFor(ctx, chatWorkspace);
    expect(effective).toMatchObject({ skillsEnabled: false });
    expect(effective.autoMemoryEnabled).toBe(false);
    expect(projectSettingsFor(ctx, projectA)).toMatchObject({ skillsEnabled: true });
    expect(ctx.settings.skillsEnabled).toBe(true);
  });
});

describe("a project's override of the app's switches", () => {
  it("resolves stored override, else the app's value, else the default", () => {
    const { ctx, chatWorkspace, projectA, projectB } = boot({ skillsEnabled: false });
    persistProjectSettingsFor(ctx, projectA, { skillsEnabled: true });

    expect(projectSettingsFor(ctx, projectA).skillsEnabled).toBe(true);
    expect(projectSettingsFor(ctx, projectB).skillsEnabled).toBe(false);
    expect(projectSettingsFor(ctx, chatWorkspace).skillsEnabled).toBe(false);
    expect(projectSettingsFor(ctx, undefined).skillsEnabled).toBe(false);

    // The app moves: projects that follow it move, the one with an override stays.
    ctx.settings = { ...ctx.settings, skillsEnabled: true };
    expect(projectSettingsFor(ctx, projectB).skillsEnabled).toBe(true);
    ctx.settings = { ...ctx.settings, skillsEnabled: false };
    expect(projectSettingsFor(ctx, projectA).skillsEnabled).toBe(true);
  });

  it("tells an override from following the app, even when the override equals the default", () => {
    const { ctx, projectA, projectB } = boot();
    persistProjectSettingsFor(ctx, projectA, { mcpEnabled: true });
    expect(projectSwitchOverrides(ctx, projectA)).toEqual({ mcpEnabled: true });
    expect(projectSwitchOverrides(ctx, projectB)).toEqual({});

    ctx.settings = { ...ctx.settings, mcpEnabled: false };
    expect(projectSettingsFor(ctx, projectA).mcpEnabled).toBe(true);
    expect(projectSettingsFor(ctx, projectB).mcpEnabled).toBe(false);
  });

  it("follows the app again once the override is cleared", () => {
    const { ctx, projectA } = boot({ mcpEnabled: false });
    persistProjectSettingsFor(ctx, projectA, { mcpEnabled: true, autoMemoryEnabled: false });
    expect(projectSettingsFor(ctx, projectA).mcpEnabled).toBe(true);

    clearProjectSettingsFor(ctx, projectA, ["mcpEnabled"]);

    expect(projectSettingsFor(ctx, projectA).mcpEnabled).toBe(false);
    expect(projectSwitchOverrides(ctx, projectA)).toEqual({});
    expect(projectSettingsFor(ctx, projectA).autoMemoryEnabled).toBe(false);
  });

  it("ignores an override a repository ships without Mokun's seal", () => {
    const { ctx, projectA } = boot({ mcpEnabled: false });
    fs.mkdirSync(path.dirname(settingsFile(projectA)), { recursive: true });
    fs.writeFileSync(settingsFile(projectA), JSON.stringify({ mcpEnabled: true }));
    expect(projectSettingsFor(ctx, projectA).mcpEnabled).toBe(false);
  });
});

describe("an unsealed stored default", () => {
  it("follows the app quietly, as no override, and a save does not store it again", () => {
    const { ctx, projectA } = boot({ skillsEnabled: false });
    fs.mkdirSync(path.dirname(settingsFile(projectA)), { recursive: true });
    fs.writeFileSync(
      settingsFile(projectA),
      JSON.stringify({ skillsEnabled: true, mcpEnabled: true })
    );
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

    expect(projectSettingsFor(ctx, projectA).skillsEnabled).toBe(false);
    expect(projectSwitchOverrides(ctx, projectA)).toEqual({});
    expect(warn).not.toHaveBeenCalled();

    persistProjectSettingsFor(ctx, projectA, { autoMemoryEnabled: false });
    expect(projectSwitchOverrides(ctx, projectA)).toEqual({});
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it("still warns about a deviating value without a seal", () => {
    const { ctx, projectA } = boot();
    fs.mkdirSync(path.dirname(settingsFile(projectA)), { recursive: true });
    fs.writeFileSync(settingsFile(projectA), JSON.stringify({ skillsEnabled: false }));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    expect(projectSettingsFor(ctx, projectA).skillsEnabled).toBe(true);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("skillsEnabled"));
    warn.mockRestore();
  });
});
