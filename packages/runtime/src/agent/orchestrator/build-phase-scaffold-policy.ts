/**
 * Build-phase scaffold plane — after `workspace_bootstrap_stack` succeeds,
 * reading the scaffold is the work, not open-ended explore.
 *
 * Without this, the explore budget treats post-bootstrap inventory reads as
 * stall, and the only legal escape becomes a junk write (`temp/discover.txt`)
 * to reset the streak — governor gaming the harness created.
 */

import { normalizeWorkspaceRelPath } from "../../workspace/workspace-scan-utils.js";
import { delegatedToolName } from "../../tools/tool-selectors.js";
import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import { readTargetPaths } from "../turn/tool-call/tool-call-parsing.js";
import { isExploreOnlyCall } from "./explore-budget-policy.js";
import type { LoopTurnContext } from "./loop-turn/loop-turn-context.js";
import { trimTrailing } from "../../utils/char-trim.js";

const BOOTSTRAP_MARKER_REL = ".mokun/stack-bootstrap.json";

/** Normalize workspace-relative paths for ledger membership. */
export function normalizeScaffoldPath(value: string): string {
  return trimTrailing(normalizeWorkspaceRelPath(value), "/");
}

/**
 * Scaffold files the model wrote itself only get the read window: they are
 * exempt from the explore budget and the stall counters reset, but a manifest
 * alone is not a scaffold — install or bootstrap evidence establishes it.
 * Returns the normalized paths it recorded.
 */
export function noteModelOwnedScaffold(
  loopCtx: Pick<LoopTurnContext, "explore" | "scaffold">,
  filesWritten: readonly string[]
): string[] {
  const paths = [...new Set(filesWritten.map(normalizeScaffoldPath))].filter(
    (p) => p !== "" && !p.endsWith("/")
  );
  for (const p of paths) loopCtx.scaffold.establishedPaths.add(p);
  loopCtx.explore.resetStreak();
  return paths;
}

/**
 * A successful `workspace_bootstrap_stack` authored these paths: the stack
 * marker counts as session-written grounding and the scaffold is established.
 */
export function establishBuildPhaseScaffold(
  loopCtx: Pick<LoopTurnContext, "explore" | "filesModifiedThisSession" | "scaffold">,
  filesWritten: readonly string[]
): void {
  for (const p of noteModelOwnedScaffold(loopCtx, [BOOTSTRAP_MARKER_REL, ...filesWritten])) {
    // Session-established, so the floor-discovery plane see
    // scaffold inventory as grounding, not blind browse.
    if (!loopCtx.filesModifiedThisSession.has(p)) {
      loopCtx.filesModifiedThisSession.set(p, "workspace_bootstrap_stack");
    }
  }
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
