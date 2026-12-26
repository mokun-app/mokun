/**
 * Path helpers shared by the workspace read and discovery handlers: map a
 * model path onto the working folder, test grant membership,
 * and name document hits the way `workspace_read` resolves them.
 */

import path from "node:path";
import { isEscapingRelative, isPathInsideOrSame } from "@mokun/core";

import { mapPathToWorkingFolder } from "../../../workspace/chat-deliverable-path-policy.js";
import { keptLocation } from "../../../workspace/chat-kept.js";
import {
  displayGrantedPath,
  resolveReadSandboxRoots,
  resolveWorkspaceGrants,
  type SandboxRootSource
} from "../../sandbox-roots.js";

export interface ReadPathDeps extends SandboxRootSource {
  workspaceRoot: string;
  workingFolder?: string | null | undefined;
}

/** Map a model read path onto the working folder, or onto where this chat kept the file in the project; anything else stays as given. */
export function mapReadPath(
  filePath: string,
  workingFolder?: string | null,
  workspaceRoot?: string
): string {
  const mapped = mapPathToWorkingFolder(filePath, workingFolder, workspaceRoot);
  if (mapped) return mapped;
  const kept = workspaceRoot ? keptLocation(workspaceRoot, filePath) : null;
  return kept ? kept.abs.split(path.sep).join("/") : filePath;
}

/** Whether a path lies inside a user-granted folder (not the workspace root). */
export function isInsideGrant(absPath: string, deps: ReadPathDeps): boolean {
  return resolveReadSandboxRoots(deps).some((root) => isPathInsideOrSame(root, absPath));
}

/** How a document hit names its file: relative to the working folder, else as workspace_read resolves it. */
export function documentDisplayPath(absPath: string, deps: ReadPathDeps): string {
  if (deps.workingFolder) {
    const rel = path.relative(deps.workingFolder, absPath);
    if (rel && !isEscapingRelative(rel)) return rel.split(path.sep).join("/");
  }
  return displayGrantedPath(absPath, {
    workspaceRoot: deps.workspaceRoot,
    grants: resolveWorkspaceGrants(deps)
  });
}
