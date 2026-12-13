import {
  finishedCallLaunchedBrowser,
  launchesBrowserEveryCall
} from "../tools/browser-launch-evidence.js";

export type ToolCallStatus = "created" | "running" | "finished" | "cancelled";

export interface ToolCallRecord {
  id: string;
  toolName: string;
  arguments: string;
  status: ToolCallStatus;
  createdAt: number;
  startedAt?: number;
  finishedAt?: number;
  result?: string;
  error?: string;
  /** The call spawned (or tried to spawn) the bundled Chromium; set by the runtime, never inferred by clients. */
  launchedBrowser?: true;
}

export type ToolCallTransition =
  | { type: "created"; id: string; toolName: string; arguments: string; at: number }
  | { type: "started"; id: string; at: number }
  | { type: "finished"; id: string; result: string; error?: string; at: number }
  | { type: "cancelled"; id: string; result: string; error?: string; at: number };

/** Idempotent projection of the append-only lifecycle log used by UI/session consumers. */
export function applyToolCallTransition(
  records: ReadonlyMap<string, ToolCallRecord>,
  transition: ToolCallTransition
): Map<string, ToolCallRecord> {
  const next = new Map(records);
  const current = next.get(transition.id);
  if (transition.type === "created") {
    if (!current) {
      next.set(transition.id, {
        id: transition.id,
        toolName: transition.toolName,
        arguments: transition.arguments,
        status: "created",
        createdAt: transition.at,
        ...(launchesBrowserEveryCall(transition.toolName) ? { launchedBrowser: true as const } : {})
      });
    }
    return next;
  }
  if (!current) return next;
  if (transition.type === "started") {
    if (current.status === "created") {
      next.set(transition.id, { ...current, status: "running", startedAt: transition.at });
    }
    return next;
  }
  if (current.status === "finished" || current.status === "cancelled") return next;
  next.set(transition.id, {
    ...current,
    status: transition.type === "cancelled" ? "cancelled" : "finished",
    finishedAt: transition.at,
    result: transition.result,
    ...(current.launchedBrowser || finishedCallLaunchedBrowser(current.toolName, transition.result)
      ? { launchedBrowser: true as const }
      : {}),
    ...(transition.error ? { error: transition.error } : {})
  });
  return next;
}

export function projectToolCallTransitions(
  transitions: readonly ToolCallTransition[]
): ToolCallRecord[] {
  let records = new Map<string, ToolCallRecord>();
  for (const transition of transitions) records = applyToolCallTransition(records, transition);
  return [...records.values()].sort((left, right) => left.createdAt - right.createdAt);
}
