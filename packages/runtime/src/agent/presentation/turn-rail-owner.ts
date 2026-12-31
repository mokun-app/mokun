/**
 * One rail per turn: at most one assistant row of a user turn carries a `turnPresentation`, the
 * latest one that has any, and it holds every step of the turn. A run that went on past an answer
 * leaves cumulative rails on several rows; they fold into the last one here.
 */
import type {
  LiveTurnPresentation,
  TurnDeliverableFile,
  TurnFilesChangedSummary,
  TurnStepSnapshot
} from "../../contracts/presentation-types.js";
import type { RunNetChanges } from "../../contracts/run-net-changes.js";
import type { StoreMessage } from "../../contracts/store-message.js";
import { authoredAnswerText } from "../../utils/authored-answer-text.js";
import { answerStep } from "./live-step-builders.js";
import { buildFilesChangedSummary, withNetChanges } from "./build-files-changed-summary.js";
import { withFilesChanged, withSteps } from "./turn-presentation-rail-backfill.js";
import { railedRows, type TurnSpan } from "./turn-presentation-reconstruct.js";

/** Whether two rails' entries stand for the same step of the turn. */
function sameStep(a: TurnStepSnapshot, b: TurnStepSnapshot): boolean {
  if (a.id === b.id) return true;
  if (a.kind !== b.kind) return false;
  if (a.kind === "tool") {
    return Boolean(a.toolCallId) && a.toolCallId === b.toolCallId && a.toolName === b.toolName;
  }
  if (a.kind === "answer") {
    if (a.messageId && b.messageId) return a.messageId === b.messageId;
    return a.summary.trim() === b.summary.trim();
  }
  const thought = a.reasoning?.trim();
  return Boolean(thought) && thought === b.reasoning?.trim();
}

/** Whether an answer step's text is this one: whole, or the cut prefix of a capped label. */
export function paintsAnswer(summary: string, text: string): boolean {
  const painted = summary.trim();
  if (painted === text) return true;
  return (
    painted.endsWith("…") && text.length > painted.length && text.startsWith(painted.slice(0, -1))
  );
}

/**
 * The row's rail followed by the row's own prose, which only a later rail can list: a row
 * without a rail shows its prose through the answer step naming it.
 */
function withOwnProse(row: StoreMessage): TurnStepSnapshot[] {
  const steps = row.turnPresentation!.steps;
  const text = row.text.trim();
  if (!text) return steps;
  const texts = [text, authoredAnswerText(row).trim()];
  const painted = steps.some(
    (step) =>
      step.kind === "answer" &&
      (step.messageId === row.id || texts.some((each) => paintsAnswer(step.summary, each)))
  );
  if (painted) return steps;
  const prose = {
    ...answerStep(row.text, row.id),
    id: `recon_answer_${row.id}`,
    startedAt: row.createdAt,
    completedAt: row.createdAt
  };
  return [...steps, prose];
}

/** `base` plus the steps only `earlier` has, each behind its predecessor there; `base` wins. */
function withMissingSteps(
  base: TurnStepSnapshot[],
  earlier: readonly TurnStepSnapshot[]
): TurnStepSnapshot[] {
  const merged = [...base];
  let at = 0;
  for (const step of earlier) {
    const found = merged.findIndex((other) => sameStep(other, step));
    if (found >= 0) {
      at = found + 1;
      continue;
    }
    merged.splice(at, 0, step);
    at += 1;
  }
  return merged.length === base.length ? base : merged;
}

function withAllFiles(
  rail: LiveTurnPresentation,
  earlier: readonly LiveTurnPresentation[]
): LiveTurnPresentation {
  const byPath = new Map<string, TurnDeliverableFile>();
  for (const each of [...earlier, rail]) {
    for (const file of each.deliverableFiles ?? []) byPath.set(file.path, file);
  }
  return byPath.size > (rail.deliverableFiles?.length ?? 0)
    ? { ...rail, deliverableFiles: [...byPath.values()] }
    : rail;
}

/** Folds the span's rails into its last railed row. False when there was at most one. */
export function collapseSpanRails(next: StoreMessage[], span: TurnSpan): boolean {
  const railed = railedRows(next, span);
  const ownerIndex = railed.pop();
  if (ownerIndex === undefined || railed.length === 0) return false;
  const owner = next[ownerIndex]!;
  const rail = owner.turnPresentation!;
  let steps = rail.steps;
  // Nearest first: where rails disagree about a step, the later one's state stays.
  for (const index of railed.toReversed()) {
    steps = withMissingSteps(steps, withOwnProse(next[index]!));
  }
  const whole = steps === rail.steps ? rail : withFilesChanged(withSteps(rail, steps));
  const earlier = railed.map((index) => next[index]!.turnPresentation!);
  next[ownerIndex] = { ...owner, turnPresentation: withAllFiles(whole, earlier) };
  for (const index of railed) {
    const { turnPresentation: _folded, ...row } = next[index]!;
    next[index] = row;
  }
  return true;
}

/** The open turn (after the latest user row) with one rail; the input itself when it has one. */
export function collapseOpenTurnRails(messages: StoreMessage[]): StoreMessage[] {
  const start = messages.findLastIndex((message) => message.role === "user") + 1;
  const next = [...messages];
  return collapseSpanRails(next, { start, end: next.length }) ? next : messages;
}

/** An empty list says a later answer names the files; a missing one would be rebuilt from the steps. */
const NAMED_LATER: TurnFilesChangedSummary = { files: [], totalAdditions: 0, totalDeletions: 0 };

/**
 * Messages sent into a run split its rail, but its changed files are one list: the run's last
 * rail names them all, and the rails above it name none. The input itself when the run has one rail.
 */
export function foldRunFiles(messages: StoreMessage[]): StoreMessage[] {
  const start =
    messages.findLastIndex((message) => message.role === "user" && !message.continuesRun) + 1;
  const railed = railedRows(messages, { start, end: messages.length });
  const last = railed.pop();
  if (last === undefined || railed.length === 0) return messages;
  const filesChanged = buildFilesChangedSummary(
    [...railed, last].flatMap((index) => messages[index]!.turnPresentation!.steps)
  );
  if (!filesChanged) return messages;
  const next = [...messages];
  for (const index of railed) next[index] = withFiles(next[index]!, NAMED_LATER);
  next[last] = withFiles(next[last]!, filesChanged);
  return next;
}

export type RunNetChangesReader = (
  runId: string,
  listed: readonly string[]
) => RunNetChanges | undefined;

/**
 * The finished run's file list as the disk holds it. The input itself when the run has no rail or
 * recorded nothing.
 */
export function withRunNetChanges(
  messages: StoreMessage[],
  read: RunNetChangesReader
): StoreMessage[] {
  const start = messages.findLastIndex(
    (message) => message.role === "user" && !message.continuesRun
  );
  const runId = messages[start]?.checkpointRunId;
  const railed = railedRows(messages, { start: start + 1, end: messages.length });
  const last = railed.at(-1);
  if (!runId || last === undefined) return messages;
  const summary = messages[last]!.turnPresentation!.filesChanged;
  const net = read(runId, summary?.files.map((file) => file.path) ?? []);
  if (!net || net.named.length + net.others.length === 0) return messages;
  const steps = railed.flatMap((index) => messages[index]!.turnPresentation!.steps);
  const next = [...messages];
  next[last] = withFiles(next[last]!, withNetChanges(summary, steps, net));
  return next;
}

function withFiles(row: StoreMessage, filesChanged: TurnFilesChangedSummary): StoreMessage {
  return { ...row, turnPresentation: { ...row.turnPresentation!, filesChanged } };
}
