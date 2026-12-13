/**
 * The absolute file a running tool step reads or writes. Which argument names
 * the file comes from the effect registries (`tool-effects.ts` writes,
 * `tool-effects-read-only.ts` reads); where it lives is decided by the grant
 * plane, exactly as the tool resolves it (a relative path lands in the chat's
 * working folder). Clients highlight this path — they never parse arguments or
 * resolve paths themselves.
 */

import {
  tryResolveGrantedReadPath,
  type GrantPathContext
} from "../../tools/definitions/handlers/sandbox-roots.js";
import { extractCallTargetPaths } from "../../tools/tool-effects-read-only.js";
import { extractWritePathsFromArgs } from "../../tools/tool-effects.js";

export interface StepTarget {
  path: string;
  access: "read" | "write";
}

/**
 * Absolute path of the one file the call names, or undefined for a call that
 * names none or several, and for a path outside every root.
 */
export function resolveStepTargetPath(
  toolName: string,
  args: Record<string, unknown>,
  ctx: GrantPathContext
): string | undefined {
  if (!ctx.workspaceRoot) return undefined;
  const named = extractCallTargetPaths(toolName, args);
  if (named.length !== 1) return undefined;
  return tryResolveGrantedReadPath(named[0]!, ctx) ?? undefined;
}

/** The step's file with what the call does to it: a write-registry subject is written, else read. */
export function resolveStepTarget(
  toolName: string,
  args: Record<string, unknown>,
  ctx: GrantPathContext
): StepTarget | undefined {
  const resolved = resolveStepTargetPath(toolName, args, ctx);
  if (!resolved) return undefined;
  const writes = extractWritePathsFromArgs(toolName, args).length > 0;
  return { path: resolved, access: writes ? "write" : "read" };
}
