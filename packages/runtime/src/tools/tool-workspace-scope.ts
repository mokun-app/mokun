/**
 * The workspace a tool call runs against when it is not the session's own:
 * a writing sub-agent's git worktree (`agent/sub-agent/sub-agent-worktree.ts`).
 *
 * Ambient (AsyncLocalStorage) for the same reason as the shell task owner:
 * sub-agents reach the builtin executor through the parent's shared closures,
 * so the only place that can swap the root for every handler at once is the
 * executor's entry (`executeBuiltinTool`). Checkpoints, the cross-session
 * write plane and agent-edit notifications stay with the parent — the
 * worktree is merged back through them when the run ends. What lies outside
 * the worktree (a granted folder) is never merged back, so its writes are
 * checkpointed by the parent's sink directly (`outsideWorktreeSink`).
 */

import { AsyncLocalStorage } from "node:async_hooks";
import path from "node:path";

import { isPathInsideOrSame } from "@mokun/core";

import type { WritePlaneCheckpointSink } from "./definitions/tool-write-plane.js";

export interface ToolWorkspaceScope {
  /** Absolute root every workspace-relative path resolves against. */
  root: string;
}

const scope = new AsyncLocalStorage<ToolWorkspaceScope>();

export function runWithToolWorkspace<T>(workspace: ToolWorkspaceScope, fn: () => T): T {
  return scope.run(workspace, fn);
}

export function currentToolWorkspace(): ToolWorkspaceScope | undefined {
  return scope.getStore();
}

/**
 * The parent's checkpoint sink narrowed to the paths outside a worktree. The
 * plane hands the sink workspace-relative paths for what lies in the worktree
 * (merged back later) and absolute ones for anything else.
 */
export function outsideWorktreeSink(
  sink: WritePlaneCheckpointSink,
  worktreeRoot: string
): WritePlaneCheckpointSink {
  const outside = (filePath: string) =>
    path.isAbsolute(filePath) && !isPathInsideOrSame(worktreeRoot, filePath);
  const untracked = (filePath: string) => ({
    coverage: { status: "untracked" as const, path: filePath },
    performed: false
  });
  return {
    recordBeforeWrite: (filePath, options) =>
      outside(filePath) ? sink.recordBeforeWrite(filePath, options) : undefined,
    removeSubject: (filePath, options) =>
      outside(filePath) && sink.removeSubject
        ? sink.removeSubject(filePath, options)
        : untracked(filePath),
    moveSubject: (from, to, options) =>
      outside(from) && outside(to) && sink.moveSubject
        ? sink.moveSubject(from, to, options)
        : untracked(to),
    ...(sink.settleCall ? { settleCall: (callId) => sink.settleCall?.(callId) } : {}),
    ...(sink.currentRunId ? { currentRunId: () => sink.currentRunId?.() } : {})
  };
}
