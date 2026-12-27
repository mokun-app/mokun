/**
 * Restore-time completion of rails that are already stored: every visible tool row of a turn has
 * one step, with what its row knows, and answer steps read like their message.
 */
import type { LiveTurnPresentation, TurnStepSnapshot } from "../../contracts/presentation-types.js";
import type { StoreMessage } from "../../contracts/store-message.js";
import { authoredAnswerText } from "../../utils/authored-answer-text.js";
import { buildFilesChangedSummary, withDiffCounts } from "./build-files-changed-summary.js";
import { turnCollapseFields } from "./build-turn-collapse-summary.js";
import { stripXmlToolCallMarkup } from "./formatters/xml-tool-markup.js";
import {
  isToolMessage,
  reconstructToolStep,
  reconstructTurnSteps,
  type TurnSpan
} from "./turn-presentation-reconstruct.js";

interface ToolRows {
  /** The visible row of each call, with its place in the transcript. */
  byCall: Map<string, { row: StoreMessage; index: number }>;
  superseded: Set<string>;
}

function toolRows(messages: readonly StoreMessage[], span: TurnSpan): ToolRows {
  const byCall: ToolRows["byCall"] = new Map();
  const superseded = new Set<string>();
  for (let index = span.start; index < span.end; index++) {
    const row = messages[index]!;
    if (!isToolMessage(row) || !row.toolCallId) continue;
    if (row.audience === "control") superseded.add(row.toolCallId);
    else byCall.set(row.toolCallId, { row, index });
  }
  return { byCall, superseded };
}

function stepCallId(step: TurnStepSnapshot): string | undefined {
  return step.kind === "tool" ? step.toolCallId : undefined;
}

/** A rebuilt step of a row stored without a call id takes the id the row was given. */
function withRebuiltCallIds(steps: TurnStepSnapshot[], rows: ToolRows): TurnStepSnapshot[] {
  const byStepId = new Map(
    [...rows.byCall.values()].map(({ row }) => [`recon_tool_${row.id}`, row.toolCallId!])
  );
  return steps.map((step) => {
    const callId = step.toolCallId ? undefined : byStepId.get(step.id);
    return callId ? { ...step, toolCallId: callId } : step;
  });
}

/**
 * A rail this migration built whose tool steps name neither a call nor a stored row (its rows
 * were restored under other ids since) is derived data that lost its rows: built again.
 */
function railSteps(
  messages: readonly StoreMessage[],
  span: TurnSpan,
  railed: readonly number[],
  rows: ToolRows
): TurnStepSnapshot[][] {
  const stored = railed.map((index) => messages[index]!.turnPresentation!);
  const steps = stored.map((rail) => withRebuiltCallIds(rail.steps, rows));
  const lost = steps[0]!.some((step) => step.kind === "tool" && !step.toolCallId);
  if (!lost || railed.length > 1 || !stored[0]!.turnId.startsWith("migrated_")) return steps;
  return [reconstructTurnSteps(messages, span)];
}

/** Superseded rows leave one step per call: in a rebuilt rail the kept row's, else the last stored. */
function withoutSupersededSteps(
  rail: LiveTurnPresentation,
  steps: TurnStepSnapshot[],
  rows: ToolRows
): TurnStepSnapshot[] {
  const rebuilt = rail.turnId.startsWith("migrated_");
  const placed = new Set<string>();
  return steps.flatMap((step) => {
    const callId = stepCallId(step);
    if (!callId || !rows.superseded.has(callId)) return [step];
    if (placed.has(callId)) return [];
    placed.add(callId);
    const last = steps.findLast((other) => stepCallId(other) === callId)!;
    const kept = rows.byCall.get(callId)?.row;
    if (!rebuilt || !kept || last.id === `recon_tool_${kept.id}`) return [last];
    return [reconstructToolStep(kept) ?? last];
  });
}

/** A step takes the counts, action lines and app view its row has and it lacks. */
function withRowFacts(step: TurnStepSnapshot, rows: ToolRows): TurnStepSnapshot {
  const callId = stepCallId(step);
  const row = callId ? rows.byCall.get(callId)?.row : undefined;
  const source = row ? reconstructToolStep(row) : null;
  if (!source) return step;
  const uncounted = step.additions === undefined && step.deletions === undefined;
  const added = {
    ...(uncounted && source.additions !== undefined ? { additions: source.additions } : {}),
    ...(uncounted && source.deletions !== undefined ? { deletions: source.deletions } : {}),
    ...(!step.actions && source.actions ? { actions: source.actions } : {}),
    ...(!step.mcpApp && source.mcpApp && step.phase !== "failed" ? { mcpApp: source.mcpApp } : {})
  };
  return Object.keys(added).length > 0 ? { ...step, ...added } : step;
}

/** Each row without a step goes before the first step of a later row, else to the end. */
function withRowSteps(
  steps: TurnStepSnapshot[],
  rows: ToolRows,
  uncovered: readonly { row: StoreMessage; index: number }[]
): TurnStepSnapshot[] {
  const merged = [...steps];
  for (const { row, index } of uncovered) {
    const step = reconstructToolStep(row);
    if (!step) continue;
    const later = merged.findIndex(
      (other) => (rows.byCall.get(stepCallId(other) ?? "")?.index ?? -1) > index
    );
    merged.splice(later < 0 ? merged.length : later, 0, step);
  }
  return merged;
}

/** A rail with other steps: everything read off them is rebuilt. */
function withSteps(rail: LiveTurnPresentation, steps: TurnStepSnapshot[]): LiveTurnPresentation {
  const {
    collapseSummary: _summary,
    collapsePhrases: _phrases,
    groups: _groups,
    filesChanged: _files,
    ...rest
  } = rail;
  const counted = withDiffCounts(steps);
  return { ...rest, steps: counted, ...turnCollapseFields(counted) };
}

/** A rail stored before the Files Changed card gets it. */
function withFilesChanged(rail: LiveTurnPresentation): LiveTurnPresentation {
  if (rail.filesChanged) return rail;
  const filesChanged = buildFilesChangedSummary(rail.steps);
  return filesChanged ? { ...rail, filesChanged } : rail;
}

export interface CompletedRails {
  /** Index of the span's last assistant that holds a rail; -1 when none does. */
  lastRailed: number;
  /** Call ids that have a step: a rail rebuilt after `lastRailed` leaves them out. */
  covered: Set<string>;
  changed: number;
}

/**
 * Completes the stored rails of one turn. Rows after the last railed assistant are left to the
 * rail rebuilt for a later assistant when there is one.
 */
export function completeStoredRails(
  next: StoreMessage[],
  span: TurnSpan,
  lastAssistant: number
): CompletedRails {
  const railed: number[] = [];
  for (let i = span.start; i < span.end; i++) {
    const message = next[i]!;
    if (message.role === "assistant" && message.turnPresentation?.steps?.length) railed.push(i);
  }
  const lastRailed = railed.at(-1) ?? -1;
  const covered = new Set<string>();
  if (lastRailed < 0) return { lastRailed, covered, changed: 0 };
  const rows = toolRows(next, span);
  const rails = railSteps(next, span, railed, rows);
  for (const step of rails.flat()) {
    const callId = stepCallId(step);
    if (callId) covered.add(callId);
  }
  // A tool step naming no call could stand for any row: nothing is added beside it.
  const unnamed = rails.flat().some((step) => step.kind === "tool" && !step.toolCallId);
  const until = unnamed ? span.start : lastRailed === lastAssistant ? span.end : lastRailed;
  const uncovered = [...rows.byCall.values()].filter(
    ({ row, index }) => index < until && !covered.has(row.toolCallId!)
  );
  let changed = 0;
  for (const [at, index] of railed.entries()) {
    const message = next[index]!;
    const rail = message.turnPresentation!;
    let steps = withoutSupersededSteps(rail, rails[at]!, rows).map((step) =>
      withRowFacts(step, rows)
    );
    if (index === lastRailed && uncovered.length > 0) {
      steps = withRowSteps(steps, rows, uncovered);
      for (const { row } of uncovered) covered.add(row.toolCallId!);
    }
    const same =
      steps.length === rail.steps.length && steps.every((step, i) => step === rail.steps[i]);
    const completed = withFilesChanged(same ? rail : withSteps(rail, steps));
    if (completed === rail) continue;
    next[index] = { ...message, turnPresentation: completed };
    changed += 1;
  }
  return { lastRailed, covered, changed };
}

/** An answer step still holding its message's text from before links and markup removal. */
function asShown(step: TurnStepSnapshot, owner: StoreMessage | undefined): TurnStepSnapshot {
  if (!owner?.text.trim() || step.summary === owner.text) return step;
  const authored = authoredAnswerText(owner);
  const painted = step.summary.trim();
  if (painted !== authored.trim() && painted !== stripXmlToolCallMarkup(authored)) return step;
  return painted === owner.text.trim() ? step : { ...step, summary: owner.text };
}

/** Answer steps of stored rails carry the same links as their messages. */
export function linkRailAnswers(messages: StoreMessage[]): StoreMessage[] {
  const byId = new Map(messages.map((message) => [message.id, message]));
  let next: StoreMessage[] | undefined;
  for (let i = 0; i < messages.length; i++) {
    const rail = messages[i]!.turnPresentation;
    if (!rail?.steps) continue;
    const steps = rail.steps.map((step) =>
      step.kind === "answer" && step.messageId ? asShown(step, byId.get(step.messageId)) : step
    );
    if (steps.every((step, k) => step === rail.steps[k])) continue;
    next ??= [...messages];
    next[i] = { ...messages[i]!, turnPresentation: { ...rail, steps } };
  }
  return next ?? messages;
}
