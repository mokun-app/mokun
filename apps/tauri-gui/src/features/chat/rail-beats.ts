/**
 * One rail group's steps as beats — the Tauri side of `contracts/rail-beats.json`
 * (Mac: MokunGUIKit). A beat is a thought and the calls it led to: each thinking step
 * starts a beat, the tools after it become chips (same-title calls merge, searches and
 * reads of one beat become one `explore` chip), the steps of one sub-agent or one
 * edit → check run fold into a single chip, and a failure the runtime marks recovered
 * rides on the chip that retried it. A running tool stays a running chip in its beat.
 * A live group opens only its last beats; the rest fold into "+N more". Steps the
 * presentation plane folded into a browser card (`browser.foldedInto`) are no chips.
 */

import type { ChatStepView, PresentationPhase } from "../../domain/presentation.js";

/**
 * Beats a live group keeps open.
 * @provenance contract
 */
export const RAIL_LIVE_WINDOW = 4;
/**
 * Targets a merged chip lists before "+N".
 * @provenance contract
 */
export const RAIL_MAX_TARGETS = 3;
/**
 * Icons of the steps that read or search: consecutive ones of a beat merge into one explore chip.
 * @provenance contract
 */
export const RAIL_EXPLORE_ICONS: readonly string[] = ["read", "search"];

export interface RailChip {
  kind: "tool" | "explore" | "agent" | "run";
  stepIds: string[];
  count: number;
  /** The shared title of a `tool` chip; null for the other kinds. */
  title: string | null;
  /** Distinct non-empty subtitles in order, at most `RAIL_MAX_TARGETS`. */
  targets: string[];
  moreTargets: number;
  missingTargets: number;
  phase: PresentationPhase;
  /** The sub-agent of an `agent` chip. */
  agentId?: string;
  /** The run of a `run` chip (`TurnGroupRun.id`). */
  runId?: string;
  /** Failed steps a later step retried: they ride on this chip instead of being chips. */
  retryIds?: string[];
}

export interface RailBeat {
  thoughtIds: string[];
  chips: RailChip[];
}

export interface BeatProjection {
  beats: RailBeat[];
  liveThoughtId: string | null;
  /** Index of the first open beat; beats before it fold into "+N more". */
  visibleFrom: number;
  /** Tool steps in the folded beats. */
  foldedSteps: number;
}

/** What the runtime's group says about its steps (`TurnGroup.recoveredStepIds` / `runs`). */
export interface RailGroupFacts {
  recoveredStepIds?: readonly string[] | undefined;
  runs?: readonly { id: string; stepIds: readonly string[] }[] | undefined;
}

export function isRunning(phase: PresentationPhase): boolean {
  return phase === "running" || phase === "pending";
}

/**
 * A stop never merges; a failure merges only with a failure, so repeated failed
 * attempts of one call are one failed chip and a success is never hidden among them.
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

/** A tool step that is a chip (or joins one): thinking, browser-folded and non-tool steps are not. */
function makesChip(step: ChatStepView): boolean {
  return step.kind === "tool" && !step.browser?.foldedInto;
}

/**
 * The runtime's own retry test: the same tool, or any lookup after a failed lookup, on the same file.
 * Without a tool name either side matches.
 */
function retries(failed: ChatStepView, later: ChatStepView): boolean {
  if (!failed.toolName || !later.toolName) return true;
  const lookups = [failed, later].every((step) => RAIL_EXPLORE_ICONS.includes(step.icon));
  if (failed.toolName !== later.toolName && !lookups) return false;
  if (!failed.targetPath || !later.targetPath) return true;
  return failed.targetPath === later.targetPath;
}

interface DraftChip {
  kind: RailChip["kind"];
  steps: ChatStepView[];
  retryIds: string[];
  agentId?: string;
  runId?: string;
}

interface DraftBeat {
  thoughtIds: string[];
  chips: DraftChip[];
}

function chipPhase(steps: readonly ChatStepView[], kind: RailChip["kind"]): PresentationPhase {
  const running = steps.find((step) => isRunning(step.phase));
  if (running) return running.phase;
  return kind === "run" ? "completed" : (steps[steps.length - 1]?.phase ?? "completed");
}

function chipOf(draft: DraftChip): RailChip {
  const distinct: string[] = [];
  let missingTargets = 0;
  if (draft.kind === "tool" || draft.kind === "explore") {
    for (const step of draft.steps) {
      const subtitle = step.subtitle?.trim();
      if (!subtitle) missingTargets += 1;
      else if (!distinct.includes(subtitle)) distinct.push(subtitle);
    }
  }
  return {
    kind: draft.kind,
    stepIds: draft.steps.map((step) => step.id),
    count: draft.steps.length,
    title: draft.kind === "tool" ? (draft.steps[0]?.title ?? null) : null,
    targets: distinct.slice(0, RAIL_MAX_TARGETS),
    moreTargets: Math.max(0, distinct.length - RAIL_MAX_TARGETS),
    missingTargets,
    phase: chipPhase(draft.steps, draft.kind),
    ...(draft.agentId ? { agentId: draft.agentId } : {}),
    ...(draft.runId ? { runId: draft.runId } : {}),
    ...(draft.retryIds.length > 0 ? { retryIds: draft.retryIds } : {})
  };
}

function exploresOnly(chip: DraftChip): boolean {
  return (
    chip.kind === "tool" &&
    chip.steps.every(
      (step) =>
        RAIL_EXPLORE_ICONS.includes(step.icon) &&
        step.phase !== "failed" &&
        step.phase !== "cancelled" &&
        !isBrowserCardStep(step)
    )
  );
}

/** Two or more consecutive read / search chips of one beat are one explore chip. */
function mergeExplores(chips: readonly DraftChip[]): DraftChip[] {
  const merged: DraftChip[] = [];
  let run: DraftChip[] = [];
  const flush = (): void => {
    if (run.length > 1) {
      merged.push({
        kind: "explore",
        steps: run.flatMap((chip) => chip.steps),
        retryIds: run.flatMap((chip) => chip.retryIds)
      });
    } else merged.push(...run);
    run = [];
  };
  for (const chip of chips) {
    if (exploresOnly(chip)) run.push(chip);
    else {
      flush();
      merged.push(chip);
    }
  }
  flush();
  return merged;
}

interface Folding {
  runOf: ReadonlyMap<string, string>;
  carriesRetry: (step: ChatStepView) => boolean;
  retriedLater: (failed: ChatStepView, index: number) => boolean;
}

function foldingOf(body: readonly ChatStepView[], facts: RailGroupFacts): Folding {
  const recovered = new Set(facts.recoveredStepIds ?? []);
  const runOf = new Map<string, string>();
  for (const run of facts.runs ?? []) for (const id of run.stepIds) runOf.set(id, run.id);
  const carriesRetry = (step: ChatStepView): boolean =>
    recovered.has(step.id) && !runOf.has(step.id) && step.phase === "failed";
  // A retried failure rides on the chip of the call that retried it; with none after it, it stays a failed chip.
  const retriedLater = (failed: ChatStepView, index: number): boolean =>
    body.some(
      (later, at) =>
        at > index && makesChip(later) && !carriesRetry(later) && retries(failed, later)
    );
  return { runOf, carriesRetry, retriedLater };
}

/** Where a tool step goes: into the chip of its sub-agent or run, onto the beat's last chip, or a new chip. */
function placeStep(
  beats: readonly DraftBeat[],
  beat: DraftBeat,
  step: ChatStepView,
  runId: string | undefined,
  carried: string[]
): void {
  const all = beats.flatMap((each) => each.chips);
  const own = runId
    ? all.find((chip) => chip.runId === runId)
    : step.subAgentId
      ? all.find((chip) => chip.agentId === step.subAgentId)
      : undefined;
  if (own) {
    own.steps.push(step);
    own.retryIds.push(...carried);
    return;
  }
  if (runId) {
    beat.chips.push({ kind: "run", steps: [step], retryIds: carried, runId });
    return;
  }
  if (step.subAgentId) {
    beat.chips.push({ kind: "agent", steps: [step], retryIds: carried, agentId: step.subAgentId });
    return;
  }
  const open = beat.chips[beat.chips.length - 1];
  const last = open?.steps[open.steps.length - 1];
  if (
    open?.kind === "tool" &&
    last &&
    last.title === step.title &&
    phasesMerge(last.phase, step.phase) &&
    !isBrowserCardStep(step) &&
    !isBrowserCardStep(last)
  ) {
    open.steps.push(step);
    open.retryIds.push(...carried);
  } else beat.chips.push({ kind: "tool", steps: [step], retryIds: carried });
}

function draftBeats(body: readonly ChatStepView[], facts: RailGroupFacts): DraftBeat[] {
  const { runOf, carriesRetry, retriedLater } = foldingOf(body, facts);
  const beats: DraftBeat[] = [];
  let afterThought = false;
  let pending: ChatStepView[] = [];
  for (const [index, step] of body.entries()) {
    if (step.kind === "thinking") {
      const last = beats[beats.length - 1];
      if (afterThought && last) last.thoughtIds.push(step.id);
      else beats.push({ thoughtIds: [step.id], chips: [] });
      afterThought = true;
      continue;
    }
    if (!makesChip(step)) continue;
    afterThought = false;
    if (carriesRetry(step) && retriedLater(step, index)) {
      pending.push(step);
      continue;
    }
    const carried = pending.filter((failed) => retries(failed, step)).map((failed) => failed.id);
    pending = pending.filter((failed) => !carried.includes(failed.id));
    let beat = beats[beats.length - 1];
    if (!beat) {
      beat = { thoughtIds: [], chips: [] };
      beats.push(beat);
    }
    placeStep(beats, beat, step, runOf.get(step.id), carried);
  }
  return beats;
}

export function projectBeats(
  steps: readonly ChatStepView[],
  live: boolean,
  facts: RailGroupFacts = {}
): BeatProjection {
  const tail = steps[steps.length - 1];
  const liveThought = live && tail?.kind === "thinking" && isRunning(tail.phase) ? tail : null;
  const beats = draftBeats(steps, facts).map((beat) => ({
    thoughtIds: beat.thoughtIds,
    chips: mergeExplores(beat.chips).map(chipOf)
  }));
  const visibleFrom = live ? Math.max(0, beats.length - RAIL_LIVE_WINDOW) : 0;
  const foldedSteps = beats
    .slice(0, visibleFrom)
    .reduce((sum, beat) => sum + beat.chips.reduce((inner, chip) => inner + chip.count, 0), 0);
  return { beats, liveThoughtId: liveThought?.id ?? null, visibleFrom, foldedSteps };
}
