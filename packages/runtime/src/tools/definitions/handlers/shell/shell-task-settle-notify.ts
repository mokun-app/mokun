/**
 * Shell background settle → history notice (Claude-style notify).
 *
 * Models that background a command otherwise spin on sleep / `shell_task` wait.
 * When a task the model holds as a background handle settles, the next turn
 * gets one short notice so it can read the result instead of polling. Extends
 * ShellTaskManager.onSettled — not a new tool.
 *
 * Only tasks the model backgrounded (a `shell_start`, or a `shell_exec` that
 * outlived its foreground wait) and has not already observed settled are
 * announced; foreground completions, collected tasks and the user's inspector
 * terminal never are. Settles are routed to the orchestrator that owns the
 * task's conversation (shell-task-owner.ts), never to "whoever bound this
 * workspace last", and never to a sub-agent's work.
 *
 * Delivery is a one-time event, so it is an append-only history notice (KV
 * rule: written once, never re-served from the tail).
 */

import { noteSettledShellCommand } from "../../../approval/session-owned-resources.js";
import { endSessionState } from "../../../../utils/session-end.js";
import type { ShellTask } from "../../../shell/shell-task-manager.js";
import { getShellManager, killShellTasksOfSession } from "../../../shell/shell-task-registry.js";
import { appendOsSandboxHint, sandboxHintContextFor } from "../../../shell/shell-sandbox-hint.js";

const registered = new WeakSet<object>();

/**
 * Background settles waiting for their conversation's next turn assembly: a
 * settle that fires mid tool batch, after the submit ended, or while the model
 * was not looking is carried into the next submit rather than dropped. Keyed
 * by session, not by orchestrator — a conversation is served by a new
 * orchestrator after a mode change or an error, and the queue must follow it.
 * Turn assembly is the safe boundary — every tool result of the previous
 * batch is already paired in history there — so delivery is append-only and
 * lands in the owning conversation.
 */
const pendingBySession = new Map<string, ShellTask[]>();

function briefCommand(command: string): string {
  const oneLine = command.replace(/\s+/g, " ").trim();
  return oneLine.length > 80 ? `${oneLine.slice(0, 77)}…` : oneLine;
}

export function formatShellTaskSettledNotice(task: ShellTask): string {
  const exit =
    typeof task.exitCode === "number"
      ? ` exit=${task.exitCode}`
      : task.signal
        ? ` signal=${task.signal}`
        : "";
  const body =
    `[BACKGROUND SHELL ${task.status.toUpperCase()}] ${task.id}${exit} — ${briefCommand(task.command)}\n` +
    (task.stoppedByUser ? "The user stopped it; do not start it again unless they ask. " : "") +
    `Its result is in. Do not sleep/poll. Use shell_task with action=read and this task_id if you need its output; otherwise continue.` +
    (task.checkpointNote ? `\n${task.checkpointNote}` : "");
  // A denial-only failure settles with no readable output of its own; carry
  // the escalate guidance on the notice so the model does not spin on it.
  // The spawn fact covers a plain "permission denied" that never says "not permitted".
  const failed = task.status === "failed" || task.status === "error";
  return appendOsSandboxHint(body, task.output, sandboxHintContextFor(task, failed));
}

function ensureSettleHandler(workspaceRoot: string): void {
  const manager = getShellManager(workspaceRoot);
  if (registered.has(manager)) return;
  registered.add(manager);
  manager.setOnSettled((task) => {
    noteSettledShellCommand(task);
    const sessionId = task.owner?.sessionId;
    if (task.status === "running" || !task.backgrounded || !sessionId) return;
    if (task.owner?.spawnedBy) return;
    const queue = pendingBySession.get(sessionId) ?? [];
    queue.push(task);
    pendingBySession.set(sessionId, queue);
  });
}

/** Open the settle channel for a workspace (once per submit). */
export function ensureShellSettleNotices(workspaceRoot: string): void {
  ensureSettleHandler(workspaceRoot);
}

/**
 * A conversation ended (deleted, or the runtime shutting it down): its
 * background tasks die, nothing queued for it will ever be delivered, and
 * every module's session-keyed state is released (`utils/session-end.ts`).
 */
export function endShellSessionWork(sessionId: string): number {
  const killed = killShellTasksOfSession(sessionId);
  pendingBySession.delete(sessionId);
  endSessionState(sessionId);
  return killed;
}

export interface ShellSettleNoticeSink {
  addHistoryNotice(content: string): void;
}

/**
 * Deliver settles queued for one conversation at a safe boundary (turn
 * assembly) as durable history notices. Settles the model already observed
 * (shell_task wait/read/kill after the settle) are skipped; delivering marks
 * the task observed. Nothing is dropped between submits — an undelivered
 * settle simply rides along into the next one.
 */
export function deliverQueuedShellSettleNotices(
  sessionId: string,
  sink: ShellSettleNoticeSink
): number {
  const queue = pendingBySession.get(sessionId);
  if (!queue?.length) return 0;
  let delivered = 0;
  for (const task of queue.splice(0)) {
    const endedAt = task.endedAt ?? 0;
    if (task.modelObservedAt !== undefined && task.modelObservedAt >= endedAt) continue;
    sink.addHistoryNotice(formatShellTaskSettledNotice(task));
    task.modelObservedAt = Date.now();
    delivered += 1;
  }
  return delivered;
}
