/**
 * Background shell-task RecoveryModes (the `wait` move family).
 *
 * Two situations, one lane (`wait_on_background_task`), distinct copy:
 * - sleep/poll thrash while a task runs (post-effect escalation);
 * - a final answer while a `shell_exec` THIS submit auto-backgrounded is
 *   still in flight and the model has not looked at it (final-turn gate).
 *   Deliberately started long-lived tasks (`shell_start`), earlier submits'
 *   work and the user's terminal never hold an answer.
 *
 * Model-facing text names `shell_task` — the canonical lifecycle frontdoor
 * offered in every mode — and `subagent_task` only when a pending handle is a
 * background sub-agent (that tool is on the wire whenever one exists).
 */

import type { RecoveryModeState } from "./recovery-mode.js";
import { RECOVERY_EVIDENCE_SCOPE } from "./recovery-evidence-scope.js";

export type BackgroundTaskRef = {
  id: string;
  command?: string;
  status?: string;
  /** Background sub-agents wait through `subagent_task`, shell tasks through `shell_task`. */
  kind?: "shell" | "subagent";
};

function taskSubjects(tasks: ReadonlyArray<BackgroundTaskRef>): { subjectPaths?: string[] } {
  return tasks.length > 0 ? { subjectPaths: tasks.slice(0, 5).map((t) => `task:${t.id}`) } : {};
}

/**
 * Repeated sleep/wait refusals while background shell tasks are still running.
 *
 * The model's terminal-trained default is `sleep N`-polling; the sleep-wait
 * policy refuses that shape and names the `shell_task` frontdoor. This recovery surfaces the
 * LIVE handle (the running task that the harness auto-backgrounded and returned
 * a task_id for) so the model converts on the next move instead of flailing
 * with more sleep/echo/readiness checks.
 *
 * `requiredNextAction: "wait_on_background_task"` is a `wait` lane — never a
 * terminal (`done`/`bootstrap`) lane, and never a `write` demand.
 */
export function buildBackgroundWaitRecoveryMode(
  runningTasks: ReadonlyArray<BackgroundTaskRef>
): RecoveryModeState {
  const summary = runningTasks
    .slice(0, 5)
    .map((t) => `\`${t.id}\``)
    .join(", ");
  return {
    kind: "background_wait",
    summary:
      runningTasks.length > 0
        ? `Background tasks are still running (${summary}). You keep waiting with \`sleep\`/readiness checks instead of collecting them.`
        : "You keep waiting with `sleep`/readiness checks while background shell tasks are still running.",
    requiredNextAction: "wait_on_background_task",
    exitCondition:
      "call `shell_task` with action=wait on a running task (or action=read/action=kill), or land a workspace write — no more `sleep`-based waiting",
    forbiddenPatterns: [
      "sleep N followed by a readiness check",
      "echo/pwd 'is it ready yet' probes",
      "re-running npm view to re-resolve what a background task already holds"
    ],
    allowedToolFamilies: ["background task lifecycle", "workspace write"],
    suggestedTools: ["shell_task"],
    ...taskSubjects(runningTasks),
    evidenceScope: RECOVERY_EVIDENCE_SCOPE.backgroundWaitThrash
  };
}

/**
 * The model tried to finish while a `shell_exec` it is implicitly waiting on
 * (auto-backgrounded after its foreground wait) is still running and unseen.
 * The exit is looking at the task — wait for its result, or read it and report
 * that it is still running (a server the user wants must keep running). Never
 * a workspace write, and never stopping the task as a way out of the gate.
 */
export function buildPendingBackgroundWorkRecoveryMode(
  pendingTasks: ReadonlyArray<BackgroundTaskRef>
): RecoveryModeState {
  const agents = pendingTasks.filter((t) => t.kind === "subagent");
  const shells = pendingTasks.filter((t) => t.kind !== "subagent");
  const ids = (tasks: ReadonlyArray<BackgroundTaskRef>): string =>
    tasks
      .slice(0, 5)
      .map((t) => `\`${t.id}\``)
      .join(", ");
  const summaryParts: string[] = [];
  if (shells.length > 0) {
    summaryParts.push(`A command you ran is still running in the background (${ids(shells)}).`);
  }
  if (agents.length > 0) {
    summaryParts.push(`A background sub-agent has not reported to you yet (${ids(agents)}).`);
  }
  const exits: string[] = [];
  if (shells.length > 0 || agents.length === 0) {
    exits.push(
      "call `shell_task` with action=wait on the task (or action=read for its output so far), then answer from what it returned — if it is meant to keep running (e.g. a server), say in the answer that it is still running"
    );
  }
  if (agents.length > 0) {
    exits.push(
      "call `subagent_task` with action=wait for the sub-agent's report (or action=stop if its work is no longer needed), then answer from it"
    );
  }
  return {
    kind: "background_wait",
    summary:
      summaryParts.length > 0
        ? `${summaryParts.join(" ")} Its result is not in yet, so a final answer now would report on unfinished work.`
        : "A command you ran is still running in the background; its result is not in yet.",
    requiredNextAction: "wait_on_background_task",
    exitCondition: exits.join("; "),
    allowedToolFamilies: ["background task lifecycle"],
    suggestedTools: [
      ...(shells.length > 0 || agents.length === 0 ? ["shell_task"] : []),
      ...(agents.length > 0 ? ["subagent_task"] : [])
    ],
    ...taskSubjects(pendingTasks),
    evidenceScope: RECOVERY_EVIDENCE_SCOPE.pendingBackgroundWork
  };
}
