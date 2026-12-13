import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

import {
  claudePluginConfigFiles,
  discoverClaudePluginSkillRoots,
  parseInstalledClaudePlugins
} from "./claude-plugin-skills.js";
import { mokunPluginRegistryFile } from "./mokun-plugin-registry.js";
import { makeTempDirSync } from "@mokun/core/test-support";

function tmp(prefix: string): string {
  return makeTempDirSync(prefix);
}

function write(file: string, content: string): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
}

function skill(dir: string, name: string): void {
  write(path.join(dir, "SKILL.md"), `---\nname: ${name}\ndescription: d\n---\nbody\n`);
}

/** HOME with a marketplace catalog clone and one installed plugin version. */
function fixtureHome(): { home: string; installPath: string } {
  const home = tmp("mokun-plugin-home-");
  const plugins = path.join(home, ".claude", "plugins");
  skill(
    path.join(plugins, "marketplaces", "mp", "plugins", "example", "skills", "example-skill"),
    "example-skill"
  );
  const installPath = path.join(plugins, "cache", "mp", "tools", "1.0.0");
  skill(path.join(installPath, "skills", "lint"), "lint");
  skill(path.join(installPath, "skills", "lint", "examples", "nested"), "nested");
  return { home, installPath };
}

function writeInstalled(home: string, body: unknown): void {
  write(path.join(home, ".claude", "plugins", "installed_plugins.json"), JSON.stringify(body));
}

function writeEnabled(settingsFile: string, enabledPlugins: unknown): void {
  write(settingsFile, JSON.stringify({ enabledPlugins }));
}

describe("discoverClaudePluginSkillRoots", () => {
  it("finds no plugin skills without installed_plugins.json (catalog clones are not installs)", () => {
    const { home } = fixtureHome();
    expect(discoverClaudePluginSkillRoots(home, undefined)).toEqual([]);
  });

  it("fails closed on an unreadable installed_plugins.json", () => {
    const { home } = fixtureHome();
    write(path.join(home, ".claude", "plugins", "installed_plugins.json"), "{not json");
    expect(discoverClaudePluginSkillRoots(home, undefined)).toEqual([]);
  });

  it("scans only enabled installs, at <installPath>/skills/*", () => {
    const { home, installPath } = fixtureHome();
    writeInstalled(home, {
      version: 2,
      plugins: { "tools@mp": [{ scope: "user", installPath, version: "1.0.0" }] }
    });
    writeEnabled(path.join(home, ".claude", "settings.json"), { "tools@mp": true });
    expect(discoverClaudePluginSkillRoots(home, undefined)).toEqual([
      {
        skillDir: path.join(installPath, "skills", "lint"),
        pluginName: "tools",
        pluginRoot: installPath,
        scope: "user"
      }
    ]);
  });

  it("qualifies both installs by marketplace when two share a plugin name", () => {
    const { home, installPath } = fixtureHome();
    const other = path.join(home, ".claude", "plugins", "cache", "mp2", "tools", "2.0.0");
    skill(path.join(other, "skills", "lint"), "lint");
    writeInstalled(home, {
      version: 2,
      plugins: {
        "tools@mp": [{ scope: "user", installPath }],
        "tools@mp2": [{ scope: "user", installPath: other }]
      }
    });
    writeEnabled(path.join(home, ".claude", "settings.json"), {
      "tools@mp": true,
      "tools@mp2": true
    });
    const roots = discoverClaudePluginSkillRoots(home, undefined);
    expect(roots.map((r) => [r.pluginName, r.pluginMarketplace, r.pluginRoot])).toEqual([
      ["tools", "mp", installPath],
      ["tools", "mp2", other]
    ]);
  });

  it("treats plugin names that normalize to one id segment as shared", () => {
    const { home, installPath } = fixtureHome();
    const other = path.join(home, ".claude", "plugins", "cache", "mp2", "my-plugin", "2.0.0");
    skill(path.join(other, "skills", "lint"), "lint");
    writeInstalled(home, {
      version: 2,
      plugins: {
        "My Plugin@mp": [{ scope: "user", installPath }],
        "my-plugin@mp2": [{ scope: "user", installPath: other }]
      }
    });
    writeEnabled(path.join(home, ".claude", "settings.json"), {
      "My Plugin@mp": true,
      "my-plugin@mp2": true
    });
    const roots = discoverClaudePluginSkillRoots(home, undefined);
    expect(roots.map((r) => [r.pluginName, r.pluginMarketplace])).toEqual([
      ["My Plugin", "mp"],
      ["my-plugin", "mp2"]
    ]);
  });

  it("fails closed: an install without an enabledPlugins entry does not load", () => {
    const { home, installPath } = fixtureHome();
    writeInstalled(home, { version: 2, plugins: { "tools@mp": [{ scope: "user", installPath }] } });
    expect(discoverClaudePluginSkillRoots(home, undefined)).toEqual([]);
    writeEnabled(path.join(home, ".claude", "settings.json"), { "other@mp": true });
    expect(discoverClaudePluginSkillRoots(home, undefined)).toEqual([]);
    // Only a real boolean `true` enables; truthy strings do not.
    writeEnabled(path.join(home, ".claude", "settings.json"), { "tools@mp": "true" });
    expect(discoverClaudePluginSkillRoots(home, undefined)).toEqual([]);
  });

  it("resolves enabledPlugins with user < project < local precedence", () => {
    const { home, installPath } = fixtureHome();
    const project = tmp("mokun-plugin-proj-");
    writeInstalled(home, { version: 2, plugins: { "tools@mp": [{ scope: "user", installPath }] } });
    writeEnabled(path.join(home, ".claude", "settings.json"), { "tools@mp": false });
    expect(discoverClaudePluginSkillRoots(home, project)).toEqual([]);

    writeEnabled(path.join(project, ".claude", "settings.json"), { "tools@mp": true });
    expect(discoverClaudePluginSkillRoots(home, project)).toHaveLength(1);

    writeEnabled(path.join(project, ".claude", "settings.local.json"), { "tools@mp": false });
    expect(discoverClaudePluginSkillRoots(home, project)).toEqual([]);

    // Legacy array form lists enabled keys.
    writeEnabled(path.join(project, ".claude", "settings.local.json"), ["tools@mp"]);
    expect(discoverClaudePluginSkillRoots(home, project)).toHaveLength(1);
  });

  it("one plugin from one marketplace in several scopes loads once: local > project > user", () => {
    const { home, installPath } = fixtureHome();
    const project = tmp("mokun-plugin-proj-");
    const projectCopy = path.join(home, ".claude", "plugins", "cache", "mp", "tools", "2.0.0");
    const localCopy = path.join(home, ".claude", "plugins", "cache", "mp", "tools", "3.0.0");
    skill(path.join(projectCopy, "skills", "lint"), "lint");
    skill(path.join(localCopy, "skills", "lint"), "lint");
    writeEnabled(path.join(home, ".claude", "settings.json"), { "tools@mp": true });
    const local = { scope: "local", installPath: localCopy, projectPath: project };
    const proj = { scope: "project", installPath: projectCopy, projectPath: project };
    const user = { scope: "user", installPath };
    for (const order of [
      [local, proj, user],
      [user, proj, local],
      [proj, local, user]
    ]) {
      writeInstalled(home, { version: 2, plugins: { "tools@mp": order } });
      const roots = discoverClaudePluginSkillRoots(home, project);
      expect(roots.map((r) => [r.scope, r.pluginRoot, r.pluginMarketplace])).toEqual([
        ["local", localCopy, undefined]
      ]);
    }
    writeInstalled(home, { version: 2, plugins: { "tools@mp": [user, proj] } });
    expect(discoverClaudePluginSkillRoots(home, project).map((r) => r.scope)).toEqual(["project"]);
  });

  it("keys that normalize alike in one marketplace are one install, never two same-id skills", () => {
    const { home, installPath } = fixtureHome();
    const other = path.join(home, ".claude", "plugins", "cache", "mp", "my-plugin", "2.0.0");
    skill(path.join(other, "skills", "lint"), "lint");
    writeInstalled(home, {
      version: 2,
      plugins: {
        "my-plugin@mp": [{ scope: "user", installPath: other }],
        "My Plugin@mp": [{ scope: "user", installPath }]
      }
    });
    writeEnabled(path.join(home, ".claude", "settings.json"), {
      "My Plugin@mp": true,
      "my-plugin@mp": true
    });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const roots = discoverClaudePluginSkillRoots(home, undefined);
    // Same scope: the smaller raw key ("My Plugin@mp" < "my-plugin@mp") wins, and it is logged.
    expect(roots.map((r) => [r.pluginName, r.pluginRoot])).toEqual([["My Plugin", installPath]]);
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });

  it("loads project-scoped installs only in their project", () => {
    const { home, installPath } = fixtureHome();
    const project = tmp("mokun-plugin-proj-");
    writeInstalled(home, {
      version: 2,
      plugins: { "tools@mp": [{ scope: "project", installPath, projectPath: project }] }
    });
    writeEnabled(path.join(project, ".claude", "settings.json"), { "tools@mp": true });
    expect(discoverClaudePluginSkillRoots(home, tmp("mokun-other-"))).toEqual([]);
    const found = discoverClaudePluginSkillRoots(home, project);
    expect(found.map((r) => r.scope)).toEqual(["project"]);
  });
});

describe("claudePluginConfigFiles", () => {
  it("lists installed_plugins.json, every enabledPlugins settings file and Mokun's install registry", () => {
    expect(claudePluginConfigFiles("/h", "/p")).toEqual([
      path.join("/h", ".claude", "plugins", "installed_plugins.json"),
      path.join("/h", ".claude", "settings.json"),
      path.join("/p", ".claude", "settings.json"),
      path.join("/p", ".claude", "settings.local.json"),
      mokunPluginRegistryFile("/h")
    ]);
    expect(claudePluginConfigFiles("/h", undefined)).toHaveLength(3);
  });
});

describe("parseInstalledClaudePlugins", () => {
  it("accepts the v1 single-entry shape", () => {
    expect(
      parseInstalledClaudePlugins({ version: 1, plugins: { "a@mp": { installPath: "/p/a" } } })
    ).toEqual([
      {
        key: "a@mp",
        pluginName: "a",
        marketplace: "mp",
        installPath: "/p/a",
        scope: "user",
        projectPath: undefined
      }
    ]);
    expect(parseInstalledClaudePlugins({ "b@mp": { installPath: "/p/b" } })).toHaveLength(1);
  });

  it("ignores malformed entries", () => {
    expect(parseInstalledClaudePlugins({ plugins: { "a@mp": [{ scope: "user" }] } })).toEqual([]);
    expect(parseInstalledClaudePlugins(null)).toEqual([]);
  });
});
