// ── Setup sharing + Claude plugin installs (IPC wiring) ────────────────────
// Adapters only: the bundle format, secret findings, preview and import live
// in the runtime (`backup/setup-bundle-*.ts`), plugin installs in
// `skills/registry/claude-plugin-installer.ts`. This file supplies what only
// the host knows — discovered skills, the MCP config writer, the refresh
// after an install.
import os from "node:os";

import {
  exportSetupBundle,
  getMokunGlobalSkillsInstallDir,
  importSetupBundle,
  installClaudePluginFromUrl,
  listMokunPlugins,
  listSetupExportCandidates,
  previewClaudePluginFromUrl,
  previewSetupBundle,
  uninstallMokunPlugin,
  type IpcServerDeps,
  type SetupExportCandidates,
  type SetupMcpServer
} from "@mokun/runtime";

import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import { finishSkillInstall } from "./skill-install-wiring.js";
import { writeSealedServerJson } from "./mcp-secret-sealing.js";

// The bundle carries the user's own setup and imports into the global skills
// folder, so it reads the shared space's catalog — never the focused project's.
function exportCandidates(ctx: GuiRuntimeContext): SetupExportCandidates {
  ctx.skillService.discover();
  // The user's own skills: not built in, not part of a plugin install.
  const skills = ctx.skillService
    .listMeta()
    .filter((skill) => skill.source !== "builtin" && !skill.pluginRoot && skill.sourceDir)
    .map((skill) => ({
      id: skill.id,
      name: skill.name,
      ...(skill.description ? { description: skill.description } : {}),
      sourceDir: skill.sourceDir
    }));
  return listSetupExportCandidates({
    configDir: ctx.configDir,
    skills,
    mcpServers: userMcpServers(ctx)
  });
}

function userMcpServers(ctx: GuiRuntimeContext): SetupMcpServer[] {
  return ctx.mcpServerManager
    .forWorkspace(ctx.mcpStacks.focusedRoot())
    .listServers()
    .filter((server) => !server.bundled)
    .map(({ scope: _scope, bundled: _bundled, surfaces: _surfaces, ...server }) => server);
}

async function reloadMcp(ctx: GuiRuntimeContext): Promise<void> {
  await ctx.mcpStacks.reloadAll(ctx.mcpStacks.focusedRoot());
}

/** Re-discover after skills from a plugin root appeared or left. */
function refreshPluginSkills(ctx: GuiRuntimeContext): void {
  finishSkillInstall(ctx, { success: true });
}

export function setupShareIpcDeps(
  ctx: GuiRuntimeContext
): Pick<IpcServerDeps, "setupShare" | "claudePlugins"> {
  const importTargets = () => {
    ctx.skillService.discover();
    return {
      configDir: ctx.configDir,
      skillTargetRoot: getMokunGlobalSkillsInstallDir(),
      existingSkills: ctx.skillService.listDiscoveredIdentities(),
      existingMcpServers: userMcpServers(ctx)
    };
  };
  return {
    setupShare: {
      listCandidates: () => exportCandidates(ctx),
      exportBundle: (input) => exportSetupBundle({ ...input, candidates: exportCandidates(ctx) }),
      previewBundle: (archivePath) => previewSetupBundle({ ...importTargets(), archivePath }),
      importBundle: async (input) => {
        const result = await importSetupBundle({
          ...importTargets(),
          ...input,
          // `disabled: true` — the pasted-JSON normalizer's off switch.
          addMcpServer: (server) =>
            writeSealedServerJson(JSON.stringify({ ...server, disabled: true }), {}, (sealed) =>
              ctx.mcpServerManager.addGlobalServer(sealed)
            )
        });
        if (result.installedSkillIds.length > 0) {
          finishSkillInstall(ctx, { success: true });
        }
        if (result.installed.some((item) => item.kind === "mcp")) await reloadMcp(ctx);
        return result;
      }
    },
    claudePlugins: {
      preview: (url) => previewClaudePluginFromUrl(url, { homeDir: os.homedir() }),
      install: async (input) => {
        const result = await installClaudePluginFromUrl(input, { homeDir: os.homedir() });
        if (result.success && !result.unchanged) {
          refreshPluginSkills(ctx);
          await reloadMcp(ctx);
        }
        return result;
      },
      list: () => listMokunPlugins(os.homedir()),
      uninstall: async (name) => {
        const result = uninstallMokunPlugin(os.homedir(), name);
        if (result.success) {
          refreshPluginSkills(ctx);
          await reloadMcp(ctx);
        }
        return result;
      }
    }
  };
}
