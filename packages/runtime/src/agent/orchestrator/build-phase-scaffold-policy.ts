/**
 * Build-phase scaffold plane — after `workspace_bootstrap_stack` succeeds,
 * reading the scaffold is the work, not open-ended explore.
 *
 * Without this, the explore budget treats post-bootstrap inventory reads as
 * stall, and the only legal escape becomes a junk write (`temp/discover.txt`)
 * to reset the streak — governor gaming the harness created.
 */

import { normalizeWorkspaceRelPath } from "../../tools/workspace-scan-utils.js";
import { delegatedToolName } from "../../tools/tool-selectors.js";
import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import { readTargetPaths } from "./tool-call-parsing.js";
import { isExploreOnlyCall } from "./explore-budget-policy.js";
import type { LoopTurnContext } from "./loop-turn-context.js";

const BOOTSTRAP_MARKER_REL = ".mokun/stack-bootstrap.json";

/** Normalize workspace-relative paths for ledger membership. */
export function normalizeScaffoldPath(value: string): string {
  return normalizeWorkspaceRelPath(value).replace(/\/+$/, "");
}

/**
 * Record bootstrap-authored paths and open a build-phase read window:
 * reset the explore/floor counters so inventory of the new scaffold does not
 * inherit pre-bootstrap stall debt.
 */
export function establishBuildPhaseScaffold(
  loopCtx: LoopTurnContext,
  filesWritten: readonly string[]
): void {
  const paths = new Set<string>();
  paths.add(BOOTSTRAP_MARKER_REL);
  for (const raw of filesWritten) {
    const normalized = normalizeScaffoldPath(raw);
    if (!normalized || normalized.endsWith("/")) continue;
    paths.add(normalized);
  }
  for (const p of paths) {
    loopCtx.scaffold.establishedPaths.add(p);
    // Treat as session-established so the floor-discovery / modified-read
    // planes see scaffold inventory as grounding, not blind browse.
    if (!loopCtx.filesModifiedThisSession.has(p)) {
      loopCtx.filesModifiedThisSession.set(p, "workspace_bootstrap_stack");
    }
  }
  loopCtx.explore.resetStreak();
  loopCtx.scaffold.markEstablished();
}

export function pathIsEstablishedScaffold(
  path: string,
  established: ReadonlySet<string> | readonly string[]
): boolean {
  const needle = normalizeScaffoldPath(path);
  if (!needle) return false;
  for (const entry of established) {
    const known = normalizeScaffoldPath(entry);
    if (needle === known || needle.startsWith(`${known}/`) || known.startsWith(`${needle}/`)) {
      return true;
    }
  }
  return false;
}

/** True when this call only inventories an established scaffold path. */
export function isBuildPhaseScaffoldReadCall(
  toolCall: ProviderToolCall,
  established: ReadonlySet<string>
): boolean {
  if (established.size === 0) return false;
  if (!isExploreOnlyCall(toolCall)) return false;
  const name = delegatedToolName(toolCall.function.name, toolCall.function.arguments);
  if (
    name === "workspace_read" ||
    name === "workspace_read_symbol" ||
    name === "workspace_reduce"
  ) {
    const paths = readTargetPaths(name, toolCall.function.arguments);
    return paths.length > 0 && paths.every((path) => pathIsEstablishedScaffold(path, established));
  }
  // ls/glob of scaffold roots still counts as explore — only path-grounded reads.
  return false;
}

/**
 * Batch that only re-reads bootstrap-established scaffold files.
 * Budget-neutral: must not raise explore/no-mutate, and must not reset them
 * (a model must not buy budget by paging scaffold forever either).
 */
export function isBuildPhaseScaffoldReadBatch(
  regularCalls: readonly ProviderToolCall[],
  spawnCallCount: number,
  established: ReadonlySet<string>
): boolean {
  if (spawnCallCount > 0) return false;
  if (regularCalls.length === 0) return false;
  if (established.size === 0) return false;
  return regularCalls.every((tc) => isBuildPhaseScaffoldReadCall(tc, established));
}
