// The folders this runtime grants to its live chats. Two planes read them:
// the project-knowledge indexer (sources) and MCP servers (`roots/list`, per
// project: `grantedFolderRoots`). A change goes through `grantedFoldersChanged`
// so neither goes stale (nor the GUI explorers' working-folder feed).

import { pathToFileURL } from "node:url";

import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import { mcpProjectRoot } from "./project-context.js";
import { effectiveWorkingFolder } from "./project-context.js";

/**
 * What a server serving `projectRoots` may see: those projects' roots plus the
 * working folder of every live chat of those projects — not another project's.
 */
export function grantedFolderRoots(
  ctx: Pick<
    GuiRuntimeContext,
    "isChatMode" | "configDir" | "workspaceRoot" | "sessionHost" | "projects"
  >,
  projectRoots: readonly string[]
): Array<{ uri: string; name: string }> {
  const folders = new Map<string, string>(projectRoots.map((root) => [root, "workspace"]));
  for (const scope of ctx.sessionHost.liveScopes()) {
    const folder = effectiveWorkingFolder(ctx, scope)?.path;
    if (!folder || folders.has(folder)) continue;
    if (projectRoots.includes(mcpProjectRoot(ctx, scope))) folders.set(folder, "working folder");
  }
  return [...folders].map(([folder, name]) => ({ uri: pathToFileURL(folder).href, name }));
}

export function grantedFoldersChanged(
  ctx: Pick<GuiRuntimeContext, "projectKnowledgeFreshness" | "mcpStacks" | "sessionHost">
): void {
  ctx.projectKnowledgeFreshness?.sourcesChanged();
  ctx.mcpStacks.notifyRootsChanged();
  // The explorers' working-folder feed follows the same set.
  ctx.sessionHost.notifyFoldersChanged();
}
