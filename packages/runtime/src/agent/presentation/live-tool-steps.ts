/** The transitions of one tool step on the live rail: opened, streamed, progressed, settled. */

import { buildToolPresentation } from "./build-tool-presentation.js";
import type { runningBrowserFacts } from "./browser-step-card.js";
import { outlineStamp } from "./conversation-outline.js";
import { readPagesDetail } from "./display-detail-web.js";
import { isPreview, withoutRunningClaims } from "./preview-step.js";
import {
  phrasesOf,
  withActivityPhrase,
  liveOutputTail,
  withoutLiveFields,
  ACTIVITY_MAX_CHARS
} from "./live-step-fields.js";
import type {
  DisplayPhrase,
  StepDesignDraft,
  StepPhrases,
  TurnStepSnapshot
} from "../../contracts/presentation-types.js";
import type { ToolProgressUpdate } from "../../display-catalog/tool-progress.js";

/** Below this the arguments stream in well under a second — no progress line. */
const ARGUMENT_STREAM_ACTIVITY_MIN_CHARS = 2_048; // @provenance design

/**
 * Live line while the model is still writing a call's arguments. A 25 kB
 * create_document took ~200 s on a local model with nothing but "Building…"
 * on screen — the size says the model is working.
 */
export function argumentStreamActivity(chars: number): string | undefined {
  if (chars < ARGUMENT_STREAM_ACTIVITY_MIN_CHARS) return undefined;
  return `Writing · ${Math.round(chars / 1024)} KB`;
}

export interface LiveToolInput {
  toolCallId: string;
  toolName: string;
  args?: Record<string, unknown>;
  argsPreview?: string;
  /** Length of the arguments streamed so far (while the model still writes them). */
  streamedArgsChars?: number;
  /** The page this write is drafting (`agent/design-page-draft.ts`). */
  designDraft?: StepDesignDraft;
}

/** What a tool step is (re)built from while its call streams or runs. */
export interface LiveToolFacts {
  input: LiveToolInput;
  presentation: ReturnType<typeof buildToolPresentation>;
  browser: ReturnType<typeof runningBrowserFacts>;
  streamActivity: string | undefined;
}

/** A running step taking the latest streamed arguments: fields of the earlier ones are dropped. */
export function restreamedToolStep(
  current: TurnStepSnapshot,
  facts: LiveToolFacts
): TurnStepSnapshot {
  const { input, presentation, browser, streamActivity } = facts;
  const {
    subtitle: _priorSubtitle,
    targetPath: _priorPath,
    targetPaths: _priorPaths,
    resolvedPath: _priorResolved,
    resolvedAccess: _priorAccess,
    command: _priorCommand,
    program: _priorProgram,
    argsPreview: _priorArgs,
    outline: _priorOutline,
    ...base
  } = current;
  return {
    ...base,
    title: presentation.title,
    summary: presentation.summary,
    ...phrasesOf(presentation),
    phase: "running",
    ...outlineStamp(presentation),
    ...browser,
    ...(presentation.subtitle ? { subtitle: presentation.subtitle } : {}),
    ...(presentation.targetPath ? { targetPath: presentation.targetPath } : {}),
    ...(presentation.targetPaths ? { targetPaths: presentation.targetPaths } : {}),
    ...(presentation.command ? { command: presentation.command } : {}),
    ...(presentation.program ? { program: presentation.program } : {}),
    ...(input.argsPreview ? { argsPreview: input.argsPreview } : {}),
    ...(streamActivity ? { activity: streamActivity } : {}),
    ...(input.designDraft ? { designDraft: input.designDraft } : {})
  };
}

export function openedToolStep(
  id: string,
  facts: LiveToolFacts,
  todo: Pick<TurnStepSnapshot, "todo">
): TurnStepSnapshot {
  const { input, presentation, browser, streamActivity } = facts;
  return {
    id,
    kind: "tool",
    phase: "running",
    title: presentation.title,
    summary: presentation.summary,
    ...phrasesOf(presentation),
    icon: presentation.icon,
    toolCallId: input.toolCallId,
    toolName: input.toolName,
    startedAt: Date.now(),
    ...outlineStamp(presentation),
    ...browser,
    ...todo,
    ...(presentation.mcpServer ? { mcpServer: presentation.mcpServer } : {}),
    ...(presentation.subtitle ? { subtitle: presentation.subtitle } : {}),
    ...(presentation.targetPath ? { targetPath: presentation.targetPath } : {}),
    ...(presentation.targetPaths ? { targetPaths: presentation.targetPaths } : {}),
    ...(presentation.command ? { command: presentation.command } : {}),
    ...(presentation.program ? { program: presentation.program } : {}),
    ...(input.argsPreview ? { argsPreview: input.argsPreview } : {}),
    ...(streamActivity ? { activity: streamActivity } : {}),
    ...(input.designDraft ? { designDraft: input.designDraft } : {})
  };
}

/** The running step with a progress update applied; null when the update changes nothing. */
export function progressedToolStep(
  current: TurnStepSnapshot,
  update: ToolProgressUpdate
): { step: TurnStepSnapshot; activity: string | undefined } | null {
  const activity = update.activity?.trim().slice(0, ACTIVITY_MAX_CHARS);
  const pages = update.pages ?? [];
  const liveOutput = update.output === undefined ? undefined : liveOutputTail(update.output);
  const printed = liveOutput !== undefined && liveOutput !== (current.liveOutput ?? "");
  const stoppable = update.shellTaskId !== undefined && update.shellTaskId !== current.shellTaskId;
  if (!activity && pages.length === 0 && !printed && !stoppable) return null;
  const detail = pages.length > 0 ? readPagesDetail(current.detail, pages) : current.detail;
  return {
    step: {
      ...(activity ? withActivityPhrase(current, update.activityPhrase) : current),
      ...(activity ? { activity } : {}),
      ...(detail ? { detail } : {}),
      ...(printed ? { liveOutput } : {}),
      ...(stoppable ? { shellTaskId: update.shellTaskId } : {})
    },
    activity
  };
}

/** The display fields a finished call brings for its step. */
export interface SettledToolPresentation {
  title?: string;
  summary?: string;
  subtitle?: string;
  /** Catalog keys behind the fields above (`StepPhrases`). */
  phrases?: StepPhrases;
  icon?: TurnStepSnapshot["icon"];
  command?: string;
  program?: string;
  /** The collapsed row's result phrase; its catalog keys ride in `phrases.outcome`. */
  outcome?: string;
  tone?: TurnStepSnapshot["tone"];
  /** UI-only unified diff — light wire strips this; expand restores via fetchTurnDetails. */
  diff?: string;
  /** What each file of a multi-file write changed. */
  fileChanges?: TurnStepSnapshot["fileChanges"];
  /** Dual-channel expand-only actions — never model history. */
  actions?: string[];
  /** MCP App view binding (no result body — that stays on the tool message). */
  mcpApp?: TurnStepSnapshot["mcpApp"];
}

export function settledToolStep(
  current: TurnStepSnapshot,
  outcome: "completed" | "failed" | "cancelled",
  stats: { additions?: number; deletions?: number } | undefined,
  presentation: SettledToolPresentation | undefined
): TurnStepSnapshot {
  const failed = outcome === "failed";
  const additions =
    stats?.additions !== undefined && stats.additions > 0 ? stats.additions : undefined;
  const deletions =
    stats?.deletions !== undefined && stats.deletions > 0 ? stats.deletions : undefined;
  const {
    subtitle: priorSubtitle,
    command: _priorCommand,
    diff: _priorDiff,
    ...settled
  } = withoutLiveFields(current);
  const base = isPreview(presentation) ? withoutRunningClaims(settled) : settled;
  return {
    ...base,
    phase: outcome,
    completedAt: Date.now(),
    ...(additions !== undefined ? { additions } : {}),
    ...(deletions !== undefined ? { deletions } : {}),
    ...(presentation?.title ? { title: presentation.title } : {}),
    // A finished step's empty summary is deliberate: the running label ("Listing .") must not outlive the run.
    ...(presentation?.summary !== undefined ? { summary: presentation.summary } : {}),
    ...phrasesOf(presentation),
    // A completion built without the call's arguments must not blank the target the running row showed.
    ...(presentation?.subtitle || priorSubtitle
      ? { subtitle: presentation?.subtitle ?? priorSubtitle }
      : {}),
    ...(presentation?.icon ? { icon: presentation.icon } : {}),
    ...(presentation?.command ? { command: presentation.command } : {}),
    ...(presentation?.program ? { program: presentation.program } : {}),
    ...(presentation?.outcome ? { outcome: presentation.outcome } : {}),
    ...(presentation?.tone ? { tone: presentation.tone } : {}),
    ...(presentation?.diff ? { diff: presentation.diff } : {}),
    ...(presentation?.fileChanges ? { fileChanges: presentation.fileChanges } : {}),
    ...(presentation?.actions?.length ? { actions: presentation.actions } : {}),
    ...(presentation?.mcpApp && !failed ? { mcpApp: presentation.mcpApp } : {})
  };
}

/** The step's presentation rebuilt for its terminal phase; null for a step without a tool name. */
export type RebuiltStep = ReturnType<typeof buildToolPresentation> | null;

export function cancelledStepFields(
  rebuilt: RebuiltStep,
  trimmed: string
): Partial<TurnStepSnapshot> {
  return rebuilt
    ? {
        title: rebuilt.title,
        ...phrasesOf(rebuilt),
        icon: rebuilt.icon,
        summary: trimmed ? trimmed.slice(0, 280) : rebuilt.summary
      }
    : trimmed
      ? { summary: trimmed.slice(0, 280) }
      : {};
}

export function failedStepFields(
  rebuilt: RebuiltStep,
  trimmed: string,
  copy: DisplayPhrase | undefined
): Partial<TurnStepSnapshot> {
  return {
    ...(rebuilt ? { title: rebuilt.title, ...phrasesOf(rebuilt), icon: rebuilt.icon } : {}),
    ...(copy ? { phrases: { ...rebuilt?.phrases, summary: copy, subtitle: copy } } : {}),
    ...(trimmed
      ? { summary: trimmed.slice(0, 280), subtitle: trimmed.slice(0, 120) }
      : rebuilt?.summary
        ? {
            summary: rebuilt.summary,
            ...(rebuilt.subtitle ? { subtitle: rebuilt.subtitle } : {})
          }
        : {})
  };
}

export const isToolInFlight = (step: TurnStepSnapshot): boolean =>
  step.kind === "tool" && (step.phase === "running" || step.phase === "pending");

/** The model's calls are written: `next` runs, the others wait their turn as pending, in place. */
export function queueBehind(steps: TurnStepSnapshot[], next: string | undefined): void {
  for (const [i, step] of steps.entries()) {
    if (!isToolInFlight(step)) continue;
    const phase = step.id === next ? "running" : "pending";
    if (step.phase !== phase) steps[i] = { ...step, phase };
  }
}

/** Moves every running / pending tool step to a terminal `phase`, in place; returns their toolCallIds. */
export function settleInFlightSteps(
  steps: TurnStepSnapshot[],
  phase: "cancelled" | "failed",
  terminalFields: (rebuilt: RebuiltStep) => Partial<TurnStepSnapshot>
): string[] {
  const settledIds: string[] = [];
  const completedAt = Date.now();
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i]!;
    if (!isToolInFlight(step)) continue;
    const rebuilt = step.toolName
      ? buildToolPresentation({
          toolName: step.toolName,
          phase,
          ...(phase === "failed" ? { isError: true } : {}),
          ...(step.argsPreview ? { argsPreview: step.argsPreview } : {})
        })
      : null;
    steps[i] = {
      ...withoutLiveFields(step),
      phase,
      completedAt,
      ...terminalFields(rebuilt)
    };
    if (step.toolCallId) settledIds.push(step.toolCallId);
  }
  return settledIds;
}
