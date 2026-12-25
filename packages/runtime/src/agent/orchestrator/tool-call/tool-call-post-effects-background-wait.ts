/**
 * Background-task wait escalation.
 *
 * `sleep N` polling in a foreground `shell_exec` runs, but costs a provider
 * round-trip per poll while `shell_task` with action=wait collects the handle
 * the harness already returned. Small local models default to the sleep shape
 * (terminal training) and then flail with echo/pwd/readiness probes.
 *
 * This post-effect counts wait-shape foreground commands (read from the call's
 * argv, never from a result) and, at the threshold, serves a `background_wait`
 * RecoveryMode that names the LIVE running tasks. It is a hint for fragile
 * serving only: a capable model that sleeps gets nothing, and nothing is ever
 * refused.
 */

import { listRunningShellTasks } from "../../../tools/definitions/handlers/shell/shell-task-manager.js";
import { currentShellTaskOwner } from "../../../tools/definitions/handlers/shell/shell-task-owner.js";
import { splitShellCommandSegments } from "../../../sandbox/shell/shell-command-segments.js";
import { resolveEffectiveStrictness } from "../../policy/harness-strictness.js";
import { resolveEffectiveShellToolName } from "../../../tools/shell/shell-task-actions.js";
import { parseNormalizedToolArguments } from "../../../tools/tool-arg-normalize.js";
import { callNeverRan } from "../turn-budget-rollback.js";
import { buildBackgroundWaitRecoveryMode } from "../../policy/recovery/recovery-mode.js";
import type { PostEffectContext } from "./tool-call-post-effects-context.js";

/** Wait-shape commands before the escalation serves the background_wait RecoveryMode. */
export const WAIT_SHAPE_RECOVERY_AFTER = 2;

/**
 * Below this a sleep is a settle pause (let a port bind, let a watcher flush),
 * which no background tool improves on.
 * @provenance design
 */
const SETTLE_PAUSE_MAX_SECONDS = 10;

const SLEEP_COMMAND_RE = /^\s*sleep\s+(\d+(?:\.\d+)?)\s*([smhd]?)\s*$/i;
const LOOP_WITH_SLEEP_RE = /\b(?:while|until|for)\b[\s\S]*?\bsleep\s+\d/i;
const UNIT_SECONDS: Readonly<Record<string, number>> = { m: 60, h: 3600, d: 86400 };

/** A polling loop with a sleep in its body, or a standalone sleep past the settle pause. */
export function isWaitShapeCommand(command: string): boolean {
  if (LOOP_WITH_SLEEP_RE.test(command)) return true;
  return splitShellCommandSegments(command.trim()).some((segment) => {
    const match = SLEEP_COMMAND_RE.exec(segment);
    if (!match) return false;
    const seconds =
      Number.parseFloat(match[1]!) * (UNIT_SECONDS[(match[2] ?? "").toLowerCase()] ?? 1);
    return seconds > SETTLE_PAUSE_MAX_SECONDS;
  });
}

const BACKGROUND_LIFECYCLE_VERBS = new Set(["shell_wait", "shell_read", "shell_kill"]);

export function isBackgroundLifecycleCall(
  call: PostEffectContext["regularCalls"][number]
): boolean {
  // Background sub-agents are handles too: waiting on / listing / stopping one
  // is the same move as `shell_task` on a shell task.
  if (call.function.name === "subagent_task")
    return !/"action"\s*:\s*"message"/.test(call.function.arguments);
  return BACKGROUND_LIFECYCLE_VERBS.has(
    resolveEffectiveShellToolName(call.function.name, call.function.arguments)
  );
}

export function applyBackgroundWaitEscalation(ctx: PostEffectContext): void {
  const { loopCtx, workspaceRoot, sink } = ctx;
  // A refused call neither engaged a handle nor polled.
  const regularCalls = ctx.regularCalls.filter((_, index) => !callNeverRan(ctx.results[index]));

  // The model engaged a background task by handle — it learned the pattern,
  // so the counter resets and no escalation is due.
  if (regularCalls.some(isBackgroundLifecycleCall)) {
    if (loopCtx.steering.waitShapeCommands > 0) loopCtx.steering.resetWaitShapeCommands();
    return;
  }

  const fragile =
    resolveEffectiveStrictness({
      domain: "recovery",
      strictnessClass: "fragile_baseline",
      servingClass: loopCtx.taskHarness.servingClass
    }) !== "off";
  const sawWaitShape = regularCalls.some((tc) => {
    if (tc.function.name !== "shell_exec") return false;
    const { command } = parseNormalizedToolArguments(tc.function.arguments) as {
      command?: unknown;
    };
    return typeof command === "string" && isWaitShapeCommand(command);
  });
  if (!fragile || !sawWaitShape) return;

  loopCtx.steering.noteWaitShapeCommand();
  if (loopCtx.steering.waitShapeCommands < WAIT_SHAPE_RECOVERY_AFTER) return;

  // Live handles: surface what THIS orchestrator's model started and got a
  // task_id for — the exact thing it failed to collect. Other chats' tasks,
  // sub-agents' tasks and the user's inspector terminal are never offered.
  let running: Array<{ id: string; command?: string; status?: string }> = [];
  const owner = currentShellTaskOwner();
  try {
    running = owner
      ? listRunningShellTasks(workspaceRoot, { orchestrator: owner.orchestrator })
      : [];
  } catch (error) {
    // No shell manager (transient bootstrap) — the mode still steers correctly.
    console.warn("[background-wait] could not list running shell tasks.", error);
  }

  if (running.length === 0) return;

  const mode = buildBackgroundWaitRecoveryMode(running);
  const evidence = `running background tasks: ${running.map((t) => t.id).join(", ")}`;
  sink.addStructuredControl(
    "background-wait",
    { kind: "recovery-mode", mode, evidence },
    { oneShot: true, ttlTurns: 2 }
  );
}
