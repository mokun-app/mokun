/**
 * Turn rail segments — Swift `TurnTimelineSegments.swift`
 * (`collapsedHistorySteps`, `resolveTurnChromeLiveStatus`).
 *
 * The rail (`liveTurnPresentation.steps` / the owner's `turnPresentation.steps`)
 * is the one ordering owner of a user turn: the runtime's `groups` say which
 * thinking/tool steps form a collapsible group, each `answer` step is mid-turn
 * prose between them.
 * Running tools never sit in a group — they are the live pulse painted below
 * the streaming answer.
 */

import {
  readTurnPresentation,
  type ChatStepView,
  type TurnGroupView
} from "../../domain/presentation.js";
import { railRowViews, type RailRowView } from "./rail-row-view.js";
import { projectRail, settleRail, type RailProjection, type RailPulse } from "./rail-rows.js";

export type TurnTimelineSegment =
  | { kind: "group"; id: string; group: TurnGroupView; steps: ChatStepView[]; ungrouped?: true }
  | { kind: "answer"; id: string; step: ChatStepView };

function isRunningPhase(phase: ChatStepView["phase"]): boolean {
  return phase === "running" || phase === "pending";
}

function isRunning(step: ChatStepView): boolean {
  return isRunningPhase(step.phase);
}

/**
 * The runtime's groups placed on the rail: a group sits where its first step does; answer steps
 * stay between groups. A run of steps no group names (a step ahead of its groups delta, a rail
 * rebuilt from the transcript, an older runtime) is one plain group without a header, so no
 * step ever disappears.
 */
function segmentTurn(
  steps: readonly ChatStepView[],
  groups: readonly TurnGroupView[]
): TurnTimelineSegment[] {
  const byStep = new Map<string, TurnGroupView>();
  for (const group of groups) for (const id of group.stepIds) byStep.set(id, group);
  const stepById = new Map(steps.map((step) => [step.id, step]));
  const placed = new Set<string>();
  const segments: TurnTimelineSegment[] = [];
  let loose: ChatStepView[] = [];
  const flushLoose = (): void => {
    const first = loose[0];
    if (!first) return;
    const group: TurnGroupView = {
      id: `group_${first.id}`,
      stepIds: loose.map((step) => step.id),
      collapses: false,
      chips: []
    };
    segments.push({ kind: "group", id: group.id, group, steps: loose, ungrouped: true });
    loose = [];
  };
  for (const step of steps) {
    if (step.kind === "answer") {
      flushLoose();
      if (answerStepText(step)) segments.push({ kind: "answer", id: step.id, step });
      continue;
    }
    const group = byStep.get(step.id);
    if (!group) {
      loose.push(step);
      continue;
    }
    flushLoose();
    if (placed.has(group.id)) continue;
    placed.add(group.id);
    segments.push({
      kind: "group",
      id: group.id,
      group,
      steps: group.stepIds.flatMap((id) => stepById.get(id) ?? [])
    });
  }
  flushLoose();
  return segments;
}

/** Whether the rail paints a header for the segment (a lone tool, or steps no group folds, has none). */
export function segmentHasHeader(segment: TurnTimelineSegment & { kind: "group" }): boolean {
  return (
    !segment.ungrouped &&
    (segment.group.collapses || !segment.steps.some((step) => step.kind === "tool"))
  );
}

/** The plan item the live rail's trailing group shows as its header; null when none does. */
export function liveRailPlanItemId(turn: unknown): string | null {
  const presentation = readTurnPresentation(turn);
  if (!presentation) return null;
  const last = segmentTurn(presentation.steps, presentation.groups ?? []).at(-1);
  return last?.kind === "group" && segmentHasHeader(last) ? (last.group.todo?.id ?? null) : null;
}

/**
 * What a hydrated snapshot is valid for: the steps and their phases. A step that
 * settles or a new one changes it, so text fetched mid-run is fetched again.
 */
export function railSignature(steps: readonly ChatStepView[]): string {
  return steps.map((step) => `${step.id}:${step.phase}`).join("|");
}

/** Plain prose of an answer step (`TurnPlainAnswerText`). */
export function answerStepText(step: ChatStepView): string {
  return step.summary.trim() || step.reasoning?.trim() || "";
}

/**
 * The rail a message row draws above its own body: without an `answer` step that
 * names the row's message, whose prose the row already paints (Swift draws it once too).
 */
export function stepsBesideRow(
  steps: readonly ChatStepView[],
  rowMessageId: string | undefined
): readonly ChatStepView[] {
  if (!rowMessageId) return steps;
  const kept = steps.filter((step) => !(step.kind === "answer" && step.messageId === rowMessageId));
  return kept.length === steps.length ? steps : kept;
}

/** The messages whose prose the rail paints as `answer` steps (the runtime names them). */
export function paintedMessageIds(steps: readonly ChatStepView[] | undefined): Set<string> {
  const ids = new Set<string>();
  for (const step of steps ?? []) {
    if (step.kind === "answer" && step.messageId) ids.add(step.messageId);
  }
  return ids;
}

type GroupRows = { projection: RailProjection; views: RailRowView[] };

/** Everything the rail derives from a turn's steps: one pure function of (steps, live), memoized on the parsed turn. */
export interface TurnRail {
  stepIndex: ReadonlyMap<string, number>;
  latestThinkingIndex: number;
  /** The running thinking step of a live rail; -1 otherwise. */
  activeThinkingIndex: number;
  hasActiveToolStep: boolean;
  segments: TurnTimelineSegment[];
  /** Rows of each group segment id; only a live trailing group folds. */
  groupRows: ReadonlyMap<string, GroupRows>;
  /** Tools in flight, painted as pulses instead of rail rows. */
  pulses: RailRowView[];
}

/** One pulse as a row view: the in-flight tool with the thoughts that ride on it. */
function pulseView(pulse: RailPulse, steps: readonly ChatStepView[]): RailRowView[] {
  const byId = new Map(steps.map((step) => [step.id, step]));
  const own = [...pulse.thoughtIds, pulse.stepId].flatMap((id) => byId.get(id) ?? []);
  return railRowViews(projectRail(own, false), own);
}

export function deriveTurnRail(
  steps: readonly ChatStepView[],
  groups: readonly TurnGroupView[],
  live: boolean
): TurnRail {
  const stepIndex = new Map(steps.map((step, index) => [step.id, index]));
  let latestThinkingIndex = -1;
  let activeThinkingIndex = -1;
  let hasActiveToolStep = false;
  steps.forEach((step, index) => {
    if (step.kind === "thinking") {
      latestThinkingIndex = index;
      if (live && isRunning(step)) activeThinkingIndex = index;
    } else if (live && step.kind === "tool" && isRunning(step)) {
      hasActiveToolStep = true;
    }
  });
  const segments = segmentTurn(steps, groups);
  const groupRows = new Map<string, GroupRows>();
  const pulses: RailRowView[] = [];
  for (const [index, segment] of segments.entries()) {
    if (segment.kind !== "group") continue;
    const trailing = live && index === segments.length - 1;
    const settled = settleRail(segment.steps, trailing);
    const projection = projectRail(settled.keptSteps, trailing, segment.group);
    const views = railRowViews(projection, settled.keptSteps, segment.group.runs);
    for (const pulse of settled.pulses) pulses.push(...pulseView(pulse, segment.steps));
    if (settled.pulses.length > 0 && views.length === 0 && projection.liveThoughtId === null) {
      segments.splice(index, 1);
      break;
    }
    groupRows.set(segment.id, { projection, views });
  }
  return {
    stepIndex,
    latestThinkingIndex,
    activeThinkingIndex,
    hasActiveToolStep,
    segments,
    groupRows,
    pulses
  };
}
