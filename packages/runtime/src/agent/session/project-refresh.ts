// Re-applies a rebuilt project context to its chats and rebuilds it after a client edit.
import {
  type ProjectHost,
  type ProjectScope,
  projectOf,
  type ProjectContext,
  projectRootOf
} from "./project-context.js";
import { projectDesign, projectMemoryScope, projectMemoryHashes } from "./project-memory.js";
import {
  designProjectSkillIds,
  designProjectAdmissibleSkillIds
} from "../../design/design-pack.js";
import { findChatProject } from "../../chat/chat-project-index.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

/**
 * Give a chat its project's structural skills and memory scope (chat mode;
 * code mode keeps the process-wide defaults). Runs at scope creation and
 * whenever the project's context is rebuilt — an unchanged set costs nothing.
 */
export function applyProjectToScope(
  ctx: Pick<ProjectHost, "isChatMode" | "workspaceRoot" | "projects" | "settings">,
  scope: Pick<ProjectScope, "workspaceOverride" | "skillService" | "memoryInjector">
): void {
  if (!ctx.isChatMode) return;
  const project = projectOf(ctx, scope);
  const design = projectDesign(project);
  // A design project keeps its output type's pack skill active (Design tab);
  // an `auto` project may load the type skill it picks.
  scope.skillService.setStructuralSkills(
    designProjectSkillIds(design),
    designProjectAdmissibleSkillIds(design)
  );
  scope.memoryInjector?.setProjectScope(projectMemoryScope(ctx, project));
}

/** Re-apply every live chat of `project` (its context was rebuilt) — or of every project. */
export function applyProjectToLiveScopes(ctx: ProjectHost, project?: ProjectContext): void {
  if (!ctx.isChatMode && project) {
    // Code mode: one workspace, one injector shared by every session of the process.
    ctx.memoryInjector?.setWorkspaceHashes(projectMemoryHashes(project));
    ctx.memoryInjector?.setWorkspaceLabels(project.codeLinks.labels);
  }
  for (const scope of ctx.sessionHost.liveScopes()) {
    if (!project || projectRootOf(ctx, scope) === project.root) applyProjectToScope(ctx, scope);
  }
}

/**
 * A client edited project `id` (manifest, documents, read-only paths): a
 * project this runtime serves rebuilds its context now, so its chats see the
 * change on their next submit. Passes the edit's result through.
 */
export function refreshedProject<T>(
  ctx: Pick<ProjectHost, "configDir" | "projects" | "refreshWorkspaceSummary">,
  id: string,
  result: T
): T {
  const root = findChatProject(ctx.configDir, id)?.rootPath;
  if (root && ctx.projects.has(root)) {
    void ctx.refreshWorkspaceSummary(root).catch((error: unknown) => {
      noteSuppressedError("project-context.refreshedProject", error, "best-effort");
    });
  }
  return result;
}

/** `refreshedProject` for several projects (a design folder's members). */
export function refreshedProjects<T>(
  ctx: Pick<ProjectHost, "configDir" | "projects" | "refreshWorkspaceSummary">,
  ids: readonly string[],
  result: T
): T {
  for (const id of ids) refreshedProject(ctx, id, undefined);
  return result;
}
