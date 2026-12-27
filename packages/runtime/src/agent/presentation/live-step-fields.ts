/** Pure edits of a live rail step's fields, shared by the tracker's transitions. */

import { filterTodosForActiveEpoch } from "./todo-obligation-scope.js";
import type { TodoItem } from "../../tools/todo.js";
import type { StepTarget } from "./resolve-step-target.js";
import { graphemeCutIndex } from "../../utils/text-segmentation.js";
import { sanitizeTerminalOutput } from "../../utils/text-utils.js";
import type {
  DisplayPhrase,
  StepPhrases,
  TurnStepSnapshot
} from "../../contracts/presentation-types.js";
import type { TurnStepTodo } from "../../contracts/turn-group-types.js";

/**
 * One rail line — long enough for a query, short enough for a collapsed row.
 * @provenance design
 */
export const ACTIVITY_MAX_CHARS = 160;

/**
 * Lines of live output a running step carries: what an opened row shows without
 * scrolling, sent whole with every change.
 * @provenance design
 */
export const LIVE_OUTPUT_MAX_LINES = 12;
/**
 * Characters of live output a running step carries: `LIVE_OUTPUT_MAX_LINES`
 * terminal lines of 100 columns.
 * @provenance derived
 */
export const LIVE_OUTPUT_MAX_CHARS = LIVE_OUTPUT_MAX_LINES * 100;

/**
 * The end of what a running tool printed, as a rail step shows it: terminal
 * escapes removed, the last lines only, never starting inside a character.
 * Empty when nothing readable was printed.
 */
export function liveOutputTail(output: string): string {
  const lines = sanitizeTerminalOutput(output).trimEnd().split("\n");
  const tail = lines.slice(-LIVE_OUTPUT_MAX_LINES).join("\n");
  if (tail.length <= LIVE_OUTPUT_MAX_CHARS) return tail;
  // Cut from the front, on a character boundary: the newest text is what the user watches.
  return tail.slice(graphemeCutIndex(tail, tail.length - LIVE_OUTPUT_MAX_CHARS));
}

/** A step whose live activity changes: its activity phrase follows (or is dropped). */
export function withActivityPhrase(
  step: TurnStepSnapshot,
  activityPhrase: DisplayPhrase | undefined
): TurnStepSnapshot {
  const { phrases: prior, ...rest } = step;
  const { activity: _prior, ...others } = prior ?? {};
  const phrases: StepPhrases = activityPhrase ? { ...others, activity: activityPhrase } : others;
  return Object.keys(phrases).length > 0 ? { ...rest, phrases } : rest;
}

/** A step without the fields that only describe an argument stream in progress. */
export function withoutArgumentStream(step: TurnStepSnapshot): TurnStepSnapshot {
  const { activity: _activity, designDraft: _designDraft, ...rest } = step;
  return rest;
}

/** A step that left `running`: the live-only target goes with the argument-stream fields. */
export function withoutLiveFields(step: TurnStepSnapshot): TurnStepSnapshot {
  const {
    resolvedPath: _resolvedPath,
    resolvedAccess: _resolvedAccess,
    liveOutput: _liveOutput,
    detail: _runningDetail,
    ...rest
  } = withoutArgumentStream(step);
  return rest;
}

/** The catalog keys of a presentation, carried with the fields they render. */
export function phrasesOf(presentation: { phrases?: StepPhrases } | undefined): {
  phrases?: StepPhrases;
} {
  return presentation?.phrases ? { phrases: presentation.phrases } : {};
}

/** A stored tool message's phrases for its rail step: the result body belongs to the message text, not the step. */
export function stepPhrasesOf(phrases: StepPhrases | undefined): { phrases?: StepPhrases } {
  if (!phrases) return {};
  const { body: _body, ...step } = phrases;
  return Object.keys(step).length > 0 ? { phrases: step } : {};
}

/**
 * A plan update re-stamps itself and the tool steps its model call streamed after it: they were
 * stamped when they arrived, before the update named the item they run under.
 */
export function restampFrom(
  steps: readonly TurnStepSnapshot[],
  from: number,
  sameCall: ReadonlySet<string>,
  todo: TurnStepTodo | undefined
): TurnStepSnapshot[] {
  return steps.map((step, index) => {
    if (index < from || !sameCall.has(step.id)) return step;
    const { todo: _prior, ...rest } = step;
    return todo ? { ...rest, todo } : rest;
  });
}

/**
 * The plan item a step that starts now runs under: the first one of the active
 * submit in progress, none otherwise — an earlier submit's plan is history.
 */
export function activeStepTodo(
  todos: readonly TodoItem[],
  activeEpochId: string | null
): TurnStepTodo | undefined {
  const active = filterTodosForActiveEpoch(todos, activeEpochId).find(
    (todo) => todo.status === "in_progress"
  );
  return active ? { id: active.id, content: active.content } : undefined;
}

/** The step with the file its running call resolved to, or without one. */
export function withResolvedTarget(
  step: TurnStepSnapshot,
  target: StepTarget | undefined
): TurnStepSnapshot {
  const { resolvedPath: _prior, resolvedAccess: _priorAccess, ...rest } = step;
  return target ? { ...rest, resolvedPath: target.path, resolvedAccess: target.access } : rest;
}
