/**
 * Which code workspaces the app keeps a runtime alive for so their scheduled
 * and folder-triggered agents fire while the app runs in the background. The
 * GUI server decides (`listScheduledWorkspaces` -> `plan`: which recent
 * workspaces to keep within the slots offered, which it dropped); the Rust
 * shell owns the processes and starts or stops exactly what it is told. Here:
 * decode the plan and map its paths back to recent-workspace ids.
 */

import { isRecord } from "./is-record.js";
import { isSamePath } from "./workspace-path.js";

/** A workspace of the recent-projects store. */
export interface KeepAliveCandidate {
  id: string;
  displayPath: string;
  lastOpened: number;
}

/** The runtime's verdict: workspace paths to keep a runtime for, and those it left out. */
export interface KeepAlivePlan {
  keep: string[];
  dropped: string[];
}

function pathsOf(value: unknown): string[] {
  return (Array.isArray(value) ? value : []).flatMap((entry): string[] => {
    const path = typeof entry === "string" ? entry : isRecord(entry) ? entry.path : undefined;
    return typeof path === "string" && path !== "" ? [path] : [];
  });
}

/** A `listScheduledWorkspaces` result; null for a failure (or an answer without a plan). */
export function readKeepAlivePlan(result: unknown): KeepAlivePlan | null {
  if (!isRecord(result) || result.success !== true || !isRecord(result.plan)) return null;
  return { keep: pathsOf(result.plan.keep), dropped: pathsOf(result.plan.dropped) };
}

/** The recent-workspace ids of the plan's paths, in the plan's order, each once. */
export function idsOfPlan(plan: KeepAlivePlan, recents: readonly KeepAliveCandidate[]): string[] {
  const ids = plan.keep.flatMap((path) => {
    const recent = recents.find((entry) => isSamePath(entry.displayPath, path));
    return recent ? [recent.id] : [];
  });
  return [...new Set(ids)];
}

/** What the shell did with the ids it was asked to keep running (`set_keep_alive_workspaces`). */
export interface KeepAliveOutcome {
  running: string[];
  /** The runtime kept crashing or never started: the shell gave up on these until the next change. */
  failed: string[];
}

export function readKeepAliveOutcome(value: unknown): KeepAliveOutcome {
  const list = (entry: unknown): string[] =>
    Array.isArray(entry) ? entry.filter((id): id is string => typeof id === "string") : [];
  return isRecord(value)
    ? { running: list(value.running), failed: list(value.failed) }
    : { running: [], failed: [] };
}
