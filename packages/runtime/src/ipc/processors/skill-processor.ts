import { commandFileHint } from "../../agent/command-files.js";
import {
  composerCommandToHint,
  listComposerCommands,
  withComposerCommandIcon,
  mcpPromptCommandHint,
  type ComposerCommandHint,
  type ComposerCommandSurface
} from "../../agent/commands.js";
import { orderComposerCommands } from "../../agent/composer-command-order.js";
import {
  isToolAllowedForClientProfile,
  resolveChatClientProfile
} from "../../tools/chat-tool-profiles.js";
import { unknownErrorMessage } from "../../utils/unknown-error.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import type { IpcSwitchScope } from "../../contracts/switch-wire.js";
import { IPC_SKILL_METHODS, type IpcActionResult, type IpcMethod } from "../protocol.js";

export interface SkillProcessorContext {
  deps: IpcServerDeps;
}

export async function handleSkillAction(
  context: SkillProcessorContext,
  method: string,
  params: unknown
): Promise<IpcActionResult> {
  if (!IPC_SKILL_METHODS.has(method as IpcMethod)) return { handled: false };
  const { deps } = context;

  switch (method) {
    case "listSkills": {
      const { workspaceRoot, scope } = (params ?? {}) as {
        workspaceRoot?: string;
        scope?: IpcSwitchScope;
      };
      const switches = deps.switchesOf?.(workspaceRoot, scope);
      return {
        handled: true,
        result: {
          skills: (await deps.listSkills?.(workspaceRoot, scope)) ?? [],
          ...(switches ? { switches } : {})
        }
      };
    }

    case "listComposerCommands":
      return { handled: true, result: { commands: await composerCommands(deps) } };

    case "installSkill": {
      const {
        path: sourcePath,
        scope,
        workspaceRoot
      } = params as {
        path: string;
        scope?: "global" | "project";
        workspaceRoot?: string;
      };
      if (!deps.installSkill) {
        throw new Error("Skill installation is not available in this runtime");
      }
      return {
        handled: true,
        result: await deps.installSkill({
          path: sourcePath,
          ...(scope ? { scope } : {}),
          ...(workspaceRoot ? { workspaceRoot } : {})
        })
      };
    }

    case "getSkill":
    case "listSkillFiles":
    case "readSkillFile":
    case "exportSkill":
    case "deleteSkill":
    case "setSkillEnabled":
      return { handled: true, result: await handleInstalledSkill(deps, method, params) };

    case "searchSkillRegistry":
    case "getRegistrySkill":
    case "installFromRegistry":
      return { handled: true, result: await handleRegistry(deps, method, params) };

    case "previewClaudePlugin":
    case "installClaudePlugin":
    case "listMokunPlugins":
    case "uninstallMokunPlugin":
      return { handled: true, result: await handleClaudePlugin(deps, method, params) };
  }

  return { handled: false };
}

async function composerCommands(
  deps: Pick<
    IpcServerDeps,
    | "getWorkspaceSummary"
    | "listCommandFiles"
    | "listMcpPromptCommands"
    | "listRecentCommands"
    | "skillService"
  >
): Promise<ComposerCommandHint[]> {
  const surface: ComposerCommandSurface = deps.skillService?.getSurfaceMode?.() ?? "code";
  const builtins = listComposerCommands(surface).map((command) => composerCommandToHint(command));
  deps.skillService?.discover();
  const skills: ComposerCommandHint[] = deps.skillService?.listCommandHints?.() ?? [];
  // Connected MCP servers' prompt templates as `/mcp__<server>__<prompt>`.
  const mcpPrompts =
    (await deps.listMcpPromptCommands?.().catch((error: unknown) => {
      console.warn(`[mcp] prompt commands unavailable: ${unknownErrorMessage(error)}`);
      return [];
    })) ?? [];
  // Hide hints whose preferred tool the profile denies (e.g. /whiteboard in a
  // website design project) — offering them would route the user into a missing tool.
  const profile = resolveChatClientProfile(deps.getWorkspaceSummary());
  // Command files never shadow a builtin or skill name (send resolves those first).
  const taken = new Set([...builtins, ...skills].map((hint) => hint.id.toLowerCase()));
  const commandFiles = (deps.listCommandFiles?.() ?? [])
    .filter((command) => !taken.has(command.id.toLowerCase()))
    .map(commandFileHint);
  const commands = [
    ...builtins,
    ...skills,
    ...commandFiles,
    ...mcpPrompts.map(mcpPromptCommandHint)
  ].filter(
    (hint) => !hint.preferredTool || isToolAllowedForClientProfile(profile, hint.preferredTool)
  );
  return orderComposerCommands(
    commands.map(withComposerCommandIcon),
    surface,
    deps.listRecentCommands?.() ?? []
  );
}

/** One installed skill: read it, its files, export, delete or switch it per project. */
async function handleInstalledSkill(
  deps: Pick<
    IpcServerDeps,
    | "deleteSkill"
    | "exportSkill"
    | "getSkill"
    | "listSkillFiles"
    | "readSkillFile"
    | "setSkillEnabled"
  >,
  method:
    | "getSkill"
    | "listSkillFiles"
    | "readSkillFile"
    | "exportSkill"
    | "deleteSkill"
    | "setSkillEnabled",
  params: unknown
): Promise<unknown> {
  switch (method) {
    case "getSkill": {
      const { id, workspaceRoot } = params as { id: string; workspaceRoot?: string };
      return { skill: (await deps.getSkill?.(id, workspaceRoot)) ?? null };
    }

    case "listSkillFiles": {
      const { id, workspaceRoot } = params as { id: string; workspaceRoot?: string };
      return (await deps.listSkillFiles?.(id, workspaceRoot)) ?? { files: [] };
    }

    case "readSkillFile": {
      const { id, relativePath, workspaceRoot } = params as {
        id: string;
        relativePath: string;
        workspaceRoot?: string;
      };
      if (!deps.readSkillFile) {
        throw new Error("Reading skill files is not available in this runtime");
      }
      return await deps.readSkillFile(id, relativePath, workspaceRoot);
    }

    case "exportSkill": {
      const { id, destinationPath, workspaceRoot } = params as {
        id: string;
        destinationPath?: string;
        workspaceRoot?: string;
      };
      if (!deps.exportSkill) {
        throw new Error("Skill export is not available in this runtime");
      }
      return await deps.exportSkill({
        id,
        ...(destinationPath ? { destinationPath } : {}),
        ...(workspaceRoot ? { workspaceRoot } : {})
      });
    }

    case "deleteSkill": {
      const { id, workspaceRoot } = params as { id: string; workspaceRoot?: string };
      if (!deps.deleteSkill) {
        throw new Error("Skill deletion is not available in this runtime");
      }
      return await deps.deleteSkill(id, workspaceRoot);
    }

    case "setSkillEnabled": {
      const { id, enabled, workspaceRoot } = params as {
        id: string;
        enabled: boolean;
        workspaceRoot: string;
      };
      if (!deps.setSkillEnabled) {
        throw new Error("Per-project skill switches are not available in this runtime");
      }
      await deps.setSkillEnabled({ id, enabled, workspaceRoot });
      return { success: true };
    }
  }
}

/** The skills.sh registry: search, lookup and install of community skills. */
async function handleRegistry(
  deps: Pick<IpcServerDeps, "getRegistrySkill" | "installFromRegistry" | "searchSkillRegistry">,
  method: string,
  params: unknown
): Promise<unknown> {
  if (method === "searchSkillRegistry") {
    const { query, page } = (params ?? {}) as { query?: string; page?: number };
    if (!deps.searchSkillRegistry) {
      throw new Error("Skill registry search is not available in this runtime");
    }
    return deps.searchSkillRegistry({
      ...(query !== undefined ? { query } : {}),
      ...(page !== undefined ? { page } : {})
    });
  }
  const { namespace, slug, scope, acknowledgedRisks, workspaceRoot } = (params ?? {}) as {
    namespace?: string;
    slug?: string;
    scope?: "global" | "project";
    acknowledgedRisks?: boolean;
    workspaceRoot?: string;
  };
  if (!namespace?.trim() || !slug?.trim()) {
    throw new Error("namespace and slug are required");
  }
  if (method === "getRegistrySkill") {
    if (!deps.getRegistrySkill) {
      throw new Error("Skill registry lookup is not available in this runtime");
    }
    return { skill: await deps.getRegistrySkill({ namespace, slug }) };
  }
  if (!deps.installFromRegistry) {
    throw new Error("Registry skill installation is not available in this runtime");
  }
  return deps.installFromRegistry({
    namespace,
    slug,
    ...(scope ? { scope } : {}),
    ...(workspaceRoot ? { workspaceRoot } : {}),
    acknowledgedRisks: acknowledgedRisks === true
  });
}

/** Claude Code plugins installed from a GitHub URL (`claude-plugin-installer.ts`). */
async function handleClaudePlugin(
  deps: Pick<IpcServerDeps, "claudePlugins">,
  method: string,
  params: unknown
): Promise<unknown> {
  const port = deps.claudePlugins;
  if (!port) return { success: false, error: "Plugin installs are not available in this runtime" };
  const input = (params ?? {}) as { url?: string; expectedDigest?: string; name?: string };
  try {
    switch (method) {
      case "previewClaudePlugin":
        return { success: true, preview: await port.preview(String(input.url).trim()) };
      case "installClaudePlugin":
        return await port.install({
          url: String(input.url).trim(),
          expectedDigest: String(input.expectedDigest)
        });
      case "listMokunPlugins":
        return { plugins: port.list() };
      default:
        if (!input.name?.trim()) return { success: false, error: "Plugin name is required" };
        return await port.uninstall(input.name.trim());
    }
  } catch (error) {
    return { success: false, error: unknownErrorMessage(error) };
  }
}
