// Knowledge roots: what a chat's project and working folder let a knowledge
// search return, and the accessors of the roots a project grants read-only.
import path from "node:path";
import { isPathInsideOrSame } from "@mokun/core";
import type { InContextFile, ProjectKnowledgeSource } from "@mokun/runtime";

import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import { effectiveWorkingFolder, projectOf, type ProjectContext } from "./project-context.js";
import type { SessionScope } from "./session-scope.js";

/** Read-only roots the project grants its chats (documents, context paths). */
export function projectReadOnlyRoots(project: ProjectContext): string[] {
  return project.chat?.readOnlyRoots ?? [];
}

/** The project's documents (kept In context): files no chat's agent may change. */
export function projectInContextFiles(project: ProjectContext): InContextFile[] {
  return project.chat?.inContextFiles ?? [];
}

export function projectKnowledgeSources(project: ProjectContext): ProjectKnowledgeSource[] {
  return project.chat?.knowledgeSources ?? [];
}

/**
 * The roots a chat's knowledge searches may return (chat mode): its project's
 * sources and grants and its own working folder. The index is shared by every
 * project this runtime serves; a chat never finds another project's — or
 * another chat's folder's — documents.
 */
export function knowledgeRootsOf(
  ctx: Pick<GuiRuntimeContext, "isChatMode" | "workspaceRoot" | "projects">,
  scope: Pick<SessionScope, "workspaceOverride" | "workingFolder">
): string[] {
  const project = projectOf(ctx, scope);
  const folder = effectiveWorkingFolder(ctx, scope);
  return [
    ...new Set(
      [
        ...projectKnowledgeSources(project).map((source) => source.path),
        ...projectReadOnlyRoots(project),
        ...(folder ? [folder.path] : [])
      ].map((root) => path.resolve(root))
    )
  ];
}

/** `candidate` is `root` or below it. */
export function isInsideRoot(candidate: string, root: string): boolean {
  return isPathInsideOrSame(root, path.resolve(candidate));
}

/**
 * Narrow a knowledge search to `roots`: explicit `pathPrefixes` keep only the
 * ones inside a root (none left → no results), otherwise the roots become the
 * prefixes. No roots → nothing (the project has no knowledge of its own).
 */
export function narrowKnowledgeSearch<O extends { pathPrefixes?: readonly string[] }>(
  options: O | undefined,
  roots: readonly string[]
): (O & { pathPrefixes: string[] }) | null {
  if (roots.length === 0) return null;
  const asked = options?.pathPrefixes;
  const prefixes = asked?.length
    ? asked.filter((prefix) => roots.some((root) => isInsideRoot(prefix, root)))
    : [...roots];
  if (prefixes.length === 0) return null;
  return { ...(options ?? ({} as O)), pathPrefixes: [...prefixes] };
}
