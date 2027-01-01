// ── Session grants ─────────────────────────────────────────────────────────
// The folders one conversation may read and write beyond its workspace.
import { existsSync } from "node:fs";
import path from "node:path";
import {
  buildWorkspaceGrants,
  chatProjectLibraryRoot,
  keptWorktreeFolders,
  allowedPathEntriesForProject,
  loadAllowedPathEntries,
  PROJECT_DESIGN_SYSTEM_DIR,
  PROJECT_DESIGN_SYSTEM_FILE,
  type WorkspaceGrant
} from "@mokun/runtime";
import { runReadFolders, effectiveWorkingFolder, projectOf, projectRootOf } from "@mokun/runtime";
import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import type { SessionScope } from "./session-scope.js";
import { projectInContextFiles, projectReadOnlyRoots } from "./knowledge-roots.js";
import { chatProjectRootFor } from "./session-worktree-wiring.js";

/**
 * Project-level `uploads/<chat>/` folders this chat's attachments live in —
 * uploads made before they moved into `chats/<sessionId>/uploads/`. The
 * transcript names them by absolute path; reading them needs a read grant.
 */
function legacyUploadRoots(ctx: GuiRuntimeContext, scope: SessionScope): string[] {
  const legacyUploads =
    path.join(path.resolve(chatProjectRootFor(ctx, scope)), "uploads") + path.sep;
  const roots = new Set<string>();
  for (const message of scope.store.getState().messages) {
    const paths = [
      ...(message.attachmentPaths ?? []),
      ...(message.documentAttachments ?? []).flatMap((doc) =>
        doc?.originalPath ? [doc.originalPath] : []
      )
    ];
    for (const stored of paths) {
      const dir = path.dirname(path.resolve(stored));
      if ((dir + path.sep).startsWith(legacyUploads)) roots.add(dir);
    }
  }
  return [...roots];
}

/** The project library is a write grant once something was promoted into it. */
function projectLibraryGrant(
  ctx: GuiRuntimeContext,
  scope: SessionScope
): { projectLibrary?: string } {
  const library = chatProjectLibraryRoot(chatProjectRootFor(ctx, scope));
  return existsSync(library) ? { projectLibrary: library } : {};
}

/**
 * An imported design system's files (fonts, stylesheets, images) and its
 * `DESIGN.md` are readable from every chat of the project; the
 * `mokun/design-system` notice names them (a long DESIGN.md is cut there and
 * read in full from this path).
 */
function projectDesignSystemRoots(ctx: GuiRuntimeContext, scope: SessionScope): string[] {
  const projectRoot = chatProjectRootFor(ctx, scope);
  return [PROJECT_DESIGN_SYSTEM_DIR, PROJECT_DESIGN_SYSTEM_FILE]
    .map((name) => path.join(projectRoot, name))
    .filter((target) => existsSync(target));
}

/**
 * The session's one grant list (working folder + project library = write,
 * user-remembered "always allow" folders = write, project context + this
 * chat's earlier uploads + an imported design system = read). Tools resolve
 * their roots from it; answer file links resolve through the same list.
 */
export function sessionWorkspaceGrants(
  ctx: GuiRuntimeContext,
  scope: SessionScope
): WorkspaceGrant[] {
  // The folders answered "always allow" in this chat's project (and the older
  // answers that were never tied to one), like the engine's path rules
  // (`PermissionPolicyEngine.forProject`). Scoped by the access the question
  // covered — a read remember must never become write consent.
  const remembered = allowedPathEntriesForProject(
    loadAllowedPathEntries(ctx.configDir),
    projectRootOf(ctx, scope)
  );
  return buildWorkspaceGrants({
    workingFolder: effectiveWorkingFolder(ctx, scope)?.path ?? null,
    ...(ctx.isChatMode ? projectLibraryGrant(ctx, scope) : {}),
    allowedWriteRoots: remembered
      .filter((entry) => entry.access === "write")
      .map((entry) => entry.pathPrefix),
    inContextFiles: projectInContextFiles(projectOf(ctx, scope)),
    readOnlyRoots: [
      ...remembered.filter((entry) => entry.access === "read").map((entry) => entry.pathPrefix),
      // This chat's project only — a runtime serves chats of several projects.
      ...projectReadOnlyRoots(projectOf(ctx, scope)),
      ...(ctx.isChatMode ? legacyUploadRoots(ctx, scope) : []),
      // The folder a folder-triggered run was started for.
      ...runReadFolders(ctx, scope.sessionId),
      // What a sub-agent's merge left out: the report names it, and this chat's agent merges it.
      ...keptWorktreeFolders(scope.controller.workspaceRoot, scope.sessionId),
      ...(ctx.isChatMode ? projectDesignSystemRoots(ctx, scope) : [])
    ]
  });
}
