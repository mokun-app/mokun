import {
  buildSkillFileTree,
  deleteSkillPackage,
  exportSkillPackage,
  getMokunGlobalSkillsInstallDir,
  getProjectSkillsInstallDir,
  getRegistrySkillDetail,
  installSkillFromRegistry,
  installSkillPackage,
  readSkillFileContent,
  searchRegistrySkills,
  type IpcServerDeps
} from "@mokun/runtime";
import { projectDisabled, setProjectDisabled, switchesOf, type SwitchScope } from "@mokun/runtime";
import { finishSkillInstall } from "./skill-install-wiring.js";
import { skillsFor, skillTargetRoot } from "@mokun/runtime";
import type { GuiRuntimeContext } from "./gui-runtime-context.js";

/** One project's skills: what the call names (else the focused chat's), discovered fresh. */
function projectSkills(ctx: GuiRuntimeContext, requested: string | undefined) {
  const root = skillTargetRoot(ctx, requested);
  const service = skillsFor(ctx, root);
  service.discover();
  return { root, service };
}

export function listSkillRows(
  ctx: GuiRuntimeContext,
  requested: string | undefined,
  scope?: SwitchScope
) {
  const { root, service } = projectSkills(ctx, requested);
  const off = scope === "global" ? [] : projectDisabled(ctx, root).skills;
  // Bundled skills are part of the app, never listed. The app's list names no project's own skills.
  return service
    .listMeta()
    .filter((skill) => skill.source !== "builtin")
    .filter((skill) => scope !== "global" || skill.source !== "project")
    .map((skill) => ({
      id: skill.id,
      name: skill.name,
      description: skill.description,
      ...(skill.slashCommand ? { slashCommand: skill.slashCommand } : {}),
      ...(skill.source ? { source: skill.source } : {}),
      ...(skill.mode ? { mode: skill.mode } : {}),
      ...(skill.priority ? { priority: skill.priority } : {}),
      scope: skill.source === "project" ? ("project" as const) : ("global" as const),
      ...(scope === "global" ? {} : { projectEnabled: !off.includes(skill.id) })
    }));
}

/** Switch one skill off / on for the project at `workspaceRoot`, then re-apply its skill filter. */
function setSkillEnabled(
  ctx: GuiRuntimeContext,
  params: { id: string; enabled: boolean; workspaceRoot: string }
): void {
  const { root, service } = projectSkills(ctx, params.workspaceRoot);
  if (!params.enabled && !service.listMeta().some((skill) => skill.id === params.id)) {
    throw new Error("Skill not found");
  }
  setProjectDisabled(ctx, root, "projectDisabledSkills", params.id, !params.enabled);
  ctx.applySkillFilter(root);
  ctx.bumpSkillsVersion();
}

function skillInstallRoot(root: string, scope: "global" | "project"): string {
  return scope === "project" ? getProjectSkillsInstallDir(root) : getMokunGlobalSkillsInstallDir();
}

async function deleteSkill(ctx: GuiRuntimeContext, id: string, requested: string | undefined) {
  const { root, service } = projectSkills(ctx, requested);
  const skill = service.getById(id);
  if (!skill?.sourceDir) {
    return { success: false, error: "Skill not found" };
  }
  if (skill.source === "builtin") {
    return { success: false, error: "Built-in skills cannot be deleted" };
  }
  // A connected MCP server's skills are its own: the next mirror would bring them back.
  if (skill.source === "remote") {
    return {
      success: false,
      error: "MCP server skills come from their server — remove the server"
    };
  }
  // Plugin skills live inside a plugin install; deleting one folder would
  // corrupt it. Uninstall the plugin (Claude Code, or Mokun's plugin list).
  if (skill.pluginRoot) {
    return {
      success: false,
      error: "Plugin skills belong to their plugin — uninstall the plugin instead"
    };
  }
  const result = await deleteSkillPackage({
    sourceDir: skill.sourceDir,
    workspaceRoot: root
  });
  if (result.success) {
    ctx.skillService.clearCache();
    service.discover();
    ctx.applySkillFilter(root);
    ctx.bumpSkillsVersion();
  }
  return result;
}

function getSkillDetail(ctx: GuiRuntimeContext, id: string, requested: string | undefined) {
  const { service } = projectSkills(ctx, requested);
  const skill = service.getById(id);
  if (!skill) return null;
  return {
    id: skill.id,
    name: skill.name,
    description: skill.description,
    content: skill.content,
    ...(skill.slashCommand ? { slashCommand: skill.slashCommand } : {}),
    ...(skill.source ? { source: skill.source } : {}),
    ...(skill.mode ? { mode: skill.mode } : {}),
    ...(skill.priority ? { priority: skill.priority } : {}),
    ...(skill.sourceDir ? { sourceDir: skill.sourceDir } : {}),
    ...(skill.filePath ? { filePath: skill.filePath } : {}),
    ...(skill.references ? { references: skill.references } : {})
  };
}

/** Searching the skills.sh registry and installing from it. */
function skillRegistryIpcDeps(
  ctx: GuiRuntimeContext
): Required<
  Pick<IpcServerDeps, "searchSkillRegistry" | "getRegistrySkill" | "installFromRegistry">
> {
  return {
    searchSkillRegistry: async ({ query, page }) =>
      searchRegistrySkills({
        ...(query !== undefined ? { query } : {}),
        ...(page !== undefined ? { page } : {})
      }),
    getRegistrySkill: async ({ namespace, slug }) => getRegistrySkillDetail({ namespace, slug }),
    installFromRegistry: async ({
      namespace,
      slug,
      scope = "global",
      acknowledgedRisks,
      workspaceRoot
    }) => {
      const { root, service } = projectSkills(ctx, workspaceRoot);
      const result = await installSkillFromRegistry({
        namespace,
        slug,
        targetRoot: skillInstallRoot(root, scope),
        scope,
        acknowledgedRisks,
        existingSkills: service.listDiscoveredIdentities()
      });
      return finishSkillInstall(ctx, result, root);
    }
  };
}

/** Skill listing, install / delete / export, and the skills.sh registry. */
export function skillIpcDeps(
  ctx: GuiRuntimeContext
): Required<
  Pick<
    IpcServerDeps,
    | "listSkills"
    | "switchesOf"
    | "installSkill"
    | "deleteSkill"
    | "setSkillEnabled"
    | "getSkill"
    | "listSkillFiles"
    | "readSkillFile"
    | "exportSkill"
    | "searchSkillRegistry"
    | "getRegistrySkill"
    | "installFromRegistry"
  >
> {
  return {
    listSkills: (workspaceRoot, scope) => listSkillRows(ctx, workspaceRoot, scope),
    switchesOf: (workspaceRoot, scope) =>
      switchesOf(ctx, scope === "global" ? undefined : skillTargetRoot(ctx, workspaceRoot)),
    installSkill: async ({ path: sourcePath, scope = "global", workspaceRoot }) => {
      const { root, service } = projectSkills(ctx, workspaceRoot);
      const result = await installSkillPackage({
        sourcePath,
        targetRoot: skillInstallRoot(root, scope),
        scope,
        existingSkills: service.listDiscoveredIdentities()
      });
      return finishSkillInstall(ctx, result, root);
    },
    deleteSkill: (id, workspaceRoot) => deleteSkill(ctx, id, workspaceRoot),
    setSkillEnabled: (params) => setSkillEnabled(ctx, params),
    getSkill: (id, workspaceRoot) => getSkillDetail(ctx, id, workspaceRoot),
    listSkillFiles: (id, workspaceRoot) => {
      const skill = projectSkills(ctx, workspaceRoot).service.getById(id);
      if (!skill?.sourceDir) return { files: [] };
      return { files: buildSkillFileTree(skill.sourceDir) };
    },
    readSkillFile: (id, relativePath, workspaceRoot) => {
      const skill = projectSkills(ctx, workspaceRoot).service.getById(id);
      if (!skill?.sourceDir) {
        throw new Error("Skill not found");
      }
      return readSkillFileContent(skill.sourceDir, relativePath);
    },
    exportSkill: ({ id, destinationPath, workspaceRoot }) => {
      const skill = projectSkills(ctx, workspaceRoot).service.getById(id);
      if (!skill?.sourceDir) {
        return Promise.resolve({ success: false, error: "Skill not found" });
      }
      return Promise.resolve(
        exportSkillPackage({
          sourceDir: skill.sourceDir,
          skillName: skill.name,
          ...(destinationPath ? { destinationPath } : {})
        })
      );
    },
    ...skillRegistryIpcDeps(ctx)
  };
}
