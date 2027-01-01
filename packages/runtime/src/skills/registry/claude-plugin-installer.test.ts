import { cpSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { loadSubAgentDefinitions } from "../../agent/sub-agent/agent-definitions.js";
import { loadCommandFiles } from "../../agent/command-files.js";
import { loadImportedClaudeHooks } from "../../agent/hooks/hook-layers.js";
import { describeProjectHooks } from "../../agent/hooks/project-hooks.js";
import { discoverClaudePluginComponents } from "../claude-plugin-components.js";
import { discoverClaudePluginSkillRoots } from "../claude-plugin-skills.js";
import { mokunPluginsRoot, readMokunPluginRegistry } from "../mokun-plugin-registry.js";
import {
  installClaudePlugin,
  listMokunPlugins,
  previewClaudePlugin,
  setMokunPluginHooks,
  uninstallMokunPlugin
} from "./claude-plugin-installer.js";
import type { GitRunner } from "./github-repo-fetch.js";

function write(file: string, content: unknown): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, typeof content === "string" ? content : JSON.stringify(content));
}

/** A repository holding one Claude plugin under `plugins/kit` on branch `main`. */
function pluginRepo(): string {
  const repo = makeTempDirSync("mokun-plugin-repo-");
  const root = path.join(repo, "plugins", "kit");
  write(path.join(root, ".claude-plugin", "plugin.json"), {
    name: "kit",
    version: "1.2.0",
    description: "Team kit"
  });
  write(
    path.join(root, "skills", "lint", "SKILL.md"),
    "---\nname: lint\ndescription: Lints\n---\nLint it.\n"
  );
  write(
    path.join(root, "commands", "ship.md"),
    "---\ndescription: Ship it\n---\nShip $ARGUMENTS\n"
  );
  write(
    path.join(root, "agents", "triage.md"),
    "---\nname: triage\ndescription: Sorts bugs\n---\nTriage carefully.\n"
  );
  write(path.join(root, "hooks", "hooks.json"), {
    hooks: { Stop: [{ hooks: [{ type: "command", command: "${CLAUDE_PLUGIN_ROOT}/notify.sh" }] }] }
  });
  write(path.join(root, "notify.sh"), "#!/bin/sh\necho done\n");
  write(path.join(root, ".mcp.json"), {
    mcpServers: { docs: { type: "http", url: "https://mcp.example.com/docs" } }
  });
  return repo;
}

/** Stand-in for git against github.com/acme/kit: ls-remote lists `main`, clone copies the fixture. */
function fakeGit(repo: string): GitRunner {
  return async (args) => {
    if (args[0] === "ls-remote")
      return `ref: refs/heads/main\tHEAD\n${"a".repeat(40)}\trefs/heads/main\n`;
    if (args[0] === "clone") {
      cpSync(repo, args[args.length - 1]!, { recursive: true });
      return "";
    }
    if (args[0] === "rev-parse") return `${"a".repeat(40)}\n`;
    throw new Error(`unexpected git ${args.join(" ")}`);
  };
}

async function previewOf(url: string, options: Parameters<typeof previewClaudePlugin>[1]) {
  const answer = await previewClaudePlugin({ url }, options);
  if (!("preview" in answer)) throw new Error("expected one plugin");
  return answer.preview;
}

const URL = "https://github.com/acme/kit/tree/main/plugins/kit";

describe("Claude plugin install from a GitHub URL", () => {
  it("previews components and warnings without writing anything", async () => {
    const home = makeTempDirSync("mokun-plugin-home-");
    const preview = await previewOf(URL, {
      homeDir: home,
      git: fakeGit(pluginRepo())
    });
    expect(preview.name).toBe("kit");
    expect(preview.version).toBe("1.2.0");
    expect(preview.source).toMatchObject({
      owner: "acme",
      repo: "kit",
      ref: "main",
      dir: "plugins/kit"
    });
    expect(preview.source.commit).toBe("a".repeat(40));
    expect(preview.components.map((c) => `${c.kind}:${c.name}`).sort()).toEqual([
      "agent:triage",
      "command:ship",
      "hook:1 hook command(s)",
      "mcp:kit-docs",
      "skill:lint"
    ]);
    const codes = preview.warnings.map((w) => w.code);
    expect(codes).toEqual(
      expect.arrayContaining([
        "hooks_need_approval",
        "mcp_needs_consent",
        "mcp_needs_sign_in",
        "scripts_present"
      ])
    );
    expect(existsSync(mokunPluginsRoot(home))).toBe(false);
  });

  it("installs with provenance, loads through the plugin planes, and uninstalls", async () => {
    const home = makeTempDirSync("mokun-plugin-home-");
    const workspaceRoot = makeTempDirSync("mokun-plugin-ws-");
    const git = fakeGit(pluginRepo());
    const preview = await previewOf(URL, { homeDir: home, git });
    const installed = await installClaudePlugin(
      { url: URL, expectedDigest: preview.digest },
      { homeDir: home, git }
    );
    expect(installed.success).toBe(true);
    const installPath = path.join(mokunPluginsRoot(home), "acme", "kit");
    expect(installed.plugin?.installPath).toBe(installPath);
    expect(readMokunPluginRegistry(home)).toEqual([
      expect.objectContaining({ name: "kit", digest: preview.digest, source: preview.source })
    ]);

    // Same component routing as Claude Code's own installs.
    expect(discoverClaudePluginSkillRoots(home, workspaceRoot).map((r) => r.skillDir)).toEqual([
      path.join(installPath, "skills", "lint")
    ]);
    const [components] = discoverClaudePluginComponents(home, workspaceRoot);
    expect(components?.install.key).toBe("kit@mokun");
    expect(loadCommandFiles({ workspaceRoot, homeDir: home }).map((c) => c.id)).toContain("ship");
    expect(loadSubAgentDefinitions({ workspaceRoot, homeDir: home }).map((d) => d.name)).toContain(
      "triage"
    );
    const configDir = makeTempDirSync("mokun-plugin-config-");
    const hooks = loadImportedClaudeHooks({ configDir, workspaceRoot, homeDir: home });
    expect(hooks.parts.map(({ path: file }) => file)).toEqual([
      path.join(installPath, "hooks", "hooks.json")
    ]);

    // Re-installing the same content is a no-op.
    const again = await installClaudePlugin(
      { url: URL, expectedDigest: preview.digest },
      { homeDir: home, git }
    );
    expect(again).toMatchObject({ success: true, unchanged: true });
    expect(listMokunPlugins(home)).toEqual([
      expect.objectContaining({ name: "kit", active: true })
    ]);

    expect(uninstallMokunPlugin(home, "kit")).toEqual({ success: true });
    expect(existsSync(installPath)).toBe(false);
    expect(readMokunPluginRegistry(home)).toEqual([]);
    expect(discoverClaudePluginComponents(home, workspaceRoot)).toEqual([]);
  });

  it("refuses an install whose content moved since the preview", async () => {
    const home = makeTempDirSync("mokun-plugin-home-");
    const result = await installClaudePlugin(
      { url: URL, expectedDigest: "0".repeat(64) },
      { homeDir: home, git: fakeGit(pluginRepo()) }
    );
    expect(result).toMatchObject({
      success: false,
      error: expect.stringMatching(/changed since the preview/)
    });
    expect(readMokunPluginRegistry(home)).toEqual([]);
  });

  it("yields to Claude Code's enabled copy of the same plugin", async () => {
    const home = makeTempDirSync("mokun-plugin-home-");
    const git = fakeGit(pluginRepo());
    const preview = await previewOf(URL, { homeDir: home, git });
    await installClaudePlugin({ url: URL, expectedDigest: preview.digest }, { homeDir: home, git });
    const claudeCopy = path.join(home, ".claude", "plugins", "cache", "mp", "kit", "1.0.0");
    write(
      path.join(claudeCopy, "skills", "lint", "SKILL.md"),
      "---\nname: lint\ndescription: d\n---\nx\n"
    );
    write(path.join(home, ".claude", "plugins", "installed_plugins.json"), {
      version: 2,
      plugins: { "kit@mp": [{ scope: "user", installPath: claudeCopy }] }
    });
    write(path.join(home, ".claude", "settings.json"), { enabledPlugins: { "kit@mp": true } });

    expect(discoverClaudePluginComponents(home, undefined).map((c) => c.install.key)).toEqual([
      "kit@mp"
    ]);
    expect(listMokunPlugins(home)).toEqual([
      expect.objectContaining({ name: "kit", active: false })
    ]);
    const again = await previewOf(URL, { homeDir: home, git });
    expect(again.warnings.map((w) => w.code)).toContain("shadowed_by_claude_code");
    expect(again.existing).toMatchObject({ sameSource: true, unchanged: true });
  });

  it("runs the hooks allowed at the install, until the user takes that back", async () => {
    const home = makeTempDirSync("mokun-plugin-home-");
    const workspaceRoot = makeTempDirSync("mokun-plugin-ws-");
    const configDir = makeTempDirSync("mokun-plugin-config-");
    const git = fakeGit(pluginRepo());
    const preview = await previewOf(URL, { homeDir: home, git });
    expect(preview.hooks).toEqual([{ event: "Stop", command: "notify.sh" }]);
    await installClaudePlugin(
      { url: URL, expectedDigest: preview.digest, allowHooks: true },
      { homeDir: home, git }
    );
    const state = () =>
      describeProjectHooks(configDir, workspaceRoot, {
        homeDir: home,
        managedPath: path.join(configDir, "none.json")
      }).sources[0]?.state;
    expect(state()).toBe("trusted");
    setMokunPluginHooks(home, "kit", false);
    expect(state()).toBe("untrusted");
  });
});
