/**
 * One rail group's steps as rows — the Tauri side of `contracts/rail-rows.json`
 * (Mac/Companion: MokunGUIKit). Thoughts are not rows: each finished thought
 * rides on the next tool row; trailing finished thoughts become one `thought`
 * row; a running thought at the end of a live group is the live line. Tools of
 * the same title merge across thoughts unless one was cancelled or only one failed. A
 * live group opens only its last rows; the rest fold into "+N more". Steps of
 * one sub-agent fold into a single `agent` row anchored at the first of them; steps the
 * presentation plane folded into a browser card (`browser.foldedInto`) are no rows. A failure the
 * runtime marks recovered is no row: it rides on the row of the call that retried it (`retryIds`); the steps of an
 * edit → check run fold into one `run` row.
 */

import type { ChatStepView, PresentationPhase } from "../../domain/presentation.js";

/**
 * Rows a live group keeps open.
 * @provenance contract
 */
export const RAIL_LIVE_WINDOW = 4;
/**
 * Targets a merged row lists before "+N".
 * @provenance contract
 */
export const RAIL_MAX_TARGETS = 3;

export interface RailRow {
  kind: "tool" | "thought" | "agent" | "run";
  stepIds: string[];
  thoughtIds: string[];
  count: number;
  /** Distinct non-empty subtitles in order, at most `RAIL_MAX_TARGETS`. */
  targets: string[];
  moreTargets: number;
  missingTargets: number;
  phase: PresentationPhase;
  /** The sub-agent of an `agent` row. */
  agentId?: string;
  /** The run of a `run` row (`TurnGroupRun.id`). */
  runId?: string;
  /** Failed steps a later step retried: they ride on this row instead of being rows. */
  retryIds?: string[];
}

export interface RailProjection {
  rows: RailRow[];
  liveThoughtId: string | null;
  /** Index of the first open row; rows before it fold into "+N more". */
  visibleFrom: number;
  /** Tool steps in the folded rows. */
  foldedSteps: number;
}

/** What the runtime's group says about its steps (`TurnGroup.recoveredStepIds` / `runs`). */
export interface RailGroupFacts {
  recoveredStepIds?: readonly string[] | undefined;
  runs?: readonly { id: string; stepIds: readonly string[] }[] | undefined;
}

function isRunning(phase: PresentationPhase): boolean {
  return phase === "running" || phase === "pending";
}

/**
 * A stop never merges; a failure merges only with a failure, so repeated failed
 * attempts of one call are one failed row and a success is never hidden among them.
 */
function phasesMerge(open: PresentationPhase, next: PresentationPhase): boolean {
  return (
    open !== "cancelled" && next !== "cancelled" && (open === "failed") === (next === "failed")
  );
}

/** The first step of a browser stretch of two or more calls: drawn as the stretch's card, never merged. */
export function isBrowserCardStep(step: ChatStepView): boolean {
  return (step.browser?.card?.count ?? 0) > 1;
}

function rowPhase(steps: readonly ChatStepView[]): PresentationPhase {
  const running = steps.find((step) => isRunning(step.phase));
  return running ? running.phase : (steps[steps.length - 1]?.phase ?? "completed");
}

interface OpenRow {
  kind: "tool" | "agent" | "run";
  steps: ChatStepView[];
  thoughtIds: string[];
  retryIds: string[];
  agentId?: string;
  runId?: string;
}

function withCarried(row: RailRow, open: OpenRow): RailRow {
  return open.retryIds.length > 0 ? { ...row, retryIds: open.retryIds } : row;
}

function agentRow(open: OpenRow): RailRow {
  return withCarried(
    {
      kind: "agent",
      stepIds: open.steps.map((step) => step.id),
      thoughtIds: open.thoughtIds,
      count: open.steps.length,
      targets: [],
      moreTargets: 0,
      missingTargets: 0,
      phase: rowPhase(open.steps),
      ...(open.agentId ? { agentId: open.agentId } : {})
    },
    open
  );
}

function runRow(open: OpenRow): RailRow {
  const running = open.steps.find((step) => isRunning(step.phase));
  return withCarried(
    {
      kind: "run",
      stepIds: open.steps.map((step) => step.id),
      thoughtIds: open.thoughtIds,
      count: open.steps.length,
      targets: [],
      moreTargets: 0,
      missingTargets: 0,
      phase: running ? running.phase : "completed",
      ...(open.runId ? { runId: open.runId } : {})
    },
    open
  );
}

function toolRow(open: OpenRow): RailRow {
  const distinct: string[] = [];
  let missingTargets = 0;
  for (const step of open.steps) {
    const subtitle = step.subtitle?.trim();
    if (!subtitle) missingTargets += 1;
    else if (!distinct.includes(subtitle)) distinct.push(subtitle);
  }
  return withCarried(
    {
      kind: "tool",
      stepIds: open.steps.map((step) => step.id),
      thoughtIds: open.thoughtIds,
      count: open.steps.length,
      targets: distinct.slice(0, RAIL_MAX_TARGETS),
      moreTargets: Math.max(0, distinct.length - RAIL_MAX_TARGETS),
      missingTargets,
      phase: rowPhase(open.steps)
    },
    open
  );
}

/** A tool step that is a row (or joins one): thinking, browser-folded and non-tool steps are not. */
function makesRow(step: ChatStepView): boolean {
  return step.kind === "tool" && !step.browser?.foldedInto;
}

/** The runtime's own retry test: the same tool on the same file. Without a tool name either side matches. */
function retries(failed: ChatStepView, later: ChatStepView): boolean {
  if (!failed.toolName || !later.toolName) return true;
  if (failed.toolName !== later.toolName) return false;
  if (!failed.targetPath || !later.targetPath) return true;
  return failed.targetPath === later.targetPath;
}

export function projectRail(
  steps: readonly ChatStepView[],
  live: boolean,
  facts: RailGroupFacts = {}
): RailProjection {
  const tail = steps[steps.length - 1];
  const liveThought = live && tail?.kind === "thinking" && isRunning(tail.phase) ? tail : null;
  const body = liveThought ? steps.slice(0, -1) : steps;
  const recovered = new Set(facts.recoveredStepIds ?? []);
  const runOf = new Map<string, string>();
  for (const run of facts.runs ?? []) for (const id of run.stepIds) runOf.set(id, run.id);
  const carriesRetry = (step: ChatStepView): boolean =>
    recovered.has(step.id) && !runOf.has(step.id) && step.phase === "failed";
  // A retried failure rides on the row of the call that retried it; with none after it, it stays a failed row.
  const retriedLater = (failed: ChatStepView, index: number): boolean =>
    body.some(
      (later, at) => at > index && makesRow(later) && !carriesRetry(later) && retries(failed, later)
    );
  const groups: OpenRow[] = [];
  let thoughts: ChatStepView[] = [];
  let pending: ChatStepView[] = [];
  for (const [index, step] of body.entries()) {
    if (step.kind === "thinking") {
      thoughts.push(step);
      continue;
    }
    if (!makesRow(step)) continue;
    if (carriesRetry(step) && retriedLater(step, index)) {
      pending.push(step);
      continue;
    }
    const open = groups[groups.length - 1];
    const ids = thoughts.map((thought) => thought.id);
    thoughts = [];
    const carried = pending.filter((failed) => retries(failed, step)).map((failed) => failed.id);
    pending = pending.filter((failed) => !carried.includes(failed.id));
    const last = open?.steps[open.steps.length - 1];
    const own = step.subAgentId ? groups.find((g) => g.agentId === step.subAgentId) : undefined;
    const runId = runOf.get(step.id);
    const runOwn = runId ? groups.find((g) => g.runId === runId) : undefined;
    const target = runOwn ?? own;
    if (target) {
      target.steps.push(step);
      target.thoughtIds.push(...ids);
      target.retryIds.push(...carried);
    } else if (runId) {
      groups.push({
        kind: "run",
        steps: [step],
        thoughtIds: ids,
        retryIds: carried,
        runId
      });
    } else if (step.subAgentId) {
      groups.push({
        kind: "agent",
        steps: [step],
        thoughtIds: ids,
        retryIds: carried,
        agentId: step.subAgentId
      });
    } else if (
      open?.kind === "tool" &&
      last &&
      last.title === step.title &&
      phasesMerge(last.phase, step.phase) &&
      !isBrowserCardStep(step) &&
      !isBrowserCardStep(last)
    ) {
      open.steps.push(step);
      open.thoughtIds.push(...ids);
      open.retryIds.push(...carried);
    } else {
      groups.push({ kind: "tool", steps: [step], thoughtIds: ids, retryIds: carried });
    }
  }
  const rows = groups.map((group) =>
    group.kind === "agent" ? agentRow(group) : group.kind === "run" ? runRow(group) : toolRow(group)
  );
  if (thoughts.length > 0) {
    rows.push({
      kind: "thought",
      stepIds: thoughts.map((thought) => thought.id),
      thoughtIds: [],
      count: thoughts.length,
      targets: [],
      moreTargets: 0,
      missingTargets: 0,
      phase: rowPhase(thoughts)
    });
  }
  const visibleFrom = live ? Math.max(0, rows.length - RAIL_LIVE_WINDOW) : 0;
  const foldedSteps = rows
    .slice(0, visibleFrom)
    .reduce((sum, row) => sum + (row.kind === "thought" ? 0 : row.count), 0);
  return { rows, liveThoughtId: liveThought?.id ?? null, visibleFrom, foldedSteps };
}

export interface RailPulse {
  stepId: string;
  /** Finished thoughts right before the tool; they ride on its pulse. */
  thoughtIds: string[];
}

function inFlight(step: ChatStepView): boolean {
  return step.kind === "tool" && !step.subAgentId && isRunning(step.phase);
}

function finishedThought(step: ChatStepView): boolean {
  return !isRunning(step.phase) || step.completedAt !== undefined;
}

/**
 * A live group settles before it projects: every tool in flight leaves the
 * rail as a pulse and takes the finished thoughts since the previous
 * non-thinking step; a thought still running stays in the kept steps.
 */
export function settleRail(
  steps: readonly ChatStepView[],
  live: boolean
): { keptSteps: ChatStepView[]; pulses: RailPulse[] } {
  if (!live) return { keptSteps: [...steps], pulses: [] };
  const keptSteps: ChatStepView[] = [];
  const pulses: RailPulse[] = [];
  let held: ChatStepView[] = [];
  for (const step of steps) {
    if (step.kind === "thinking") {
      held.push(step);
    } else if (inFlight(step)) {
      pulses.push({ stepId: step.id, thoughtIds: held.filter(finishedThought).map((t) => t.id) });
      keptSteps.push(...held.filter((thought) => !finishedThought(thought)));
      held = [];
    } else {
      keptSteps.push(...held, step);
      held = [];
    }
  }
  return { keptSteps: [...keptSteps, ...held], pulses };
}
