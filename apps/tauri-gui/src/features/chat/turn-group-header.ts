/**
 * Rendering of a runtime turn group's header. The runtime owns which steps form a group, whether it
 * folds, its headline and its chips (`TurnGroup`); this module only draws them: the running thinking
 * chip gets a live clock from the step's `startedAt`, the header icon follows the steps' glyphs, and
 * the writing steps' +/- are summed.
 */

import type { ChatStepView, TurnGroupView } from "../../domain/presentation.js";
import { railHeader, type RailHeaderChip } from "../../domain/rail-header.js";
import { uiText } from "../../i18n/ui-text.js";
import { runningLabel } from "./rail-beat-view.js";
import { isRunning } from "./rail-beats.js";

const THINKING_CHIP_KEY = "collapse.thinking";

/**
 * Below this a running thought keeps the runtime's clockless "Thinking…".
 * @provenance design
 */
const MIN_CLOCK_MS = 500;

export interface GroupHeader {
  headline: string | undefined;
  /** The runtime chips in order, with their phrase keys (`railHeader` sorts them). */
  chips: Array<RailHeaderChip & { failed: boolean }>;
  /** The clock text of the thought in flight; null when none runs. */
  runningThoughtLabel: string | null;
  stepCount: number;
}

/** What the header says as one phrase, for the accessible name: the title, the clock, then what trails. */
export function groupHeaderLabel(
  header: GroupHeader,
  expanded: boolean,
  hasFoldedRows: boolean,
  fallback?: string
): string {
  const parts = railHeader({ ...header, headlineText: header.headline, expanded, hasFoldedRows });
  const words = [
    parts.title.map((part) => part.text).join(", "),
    parts.clock,
    parts.trailing
  ].filter(Boolean);
  return words.length > 0
    ? words.join(", ")
    : (fallback ?? uiText("chat.turn.steps", { count: header.stepCount }));
}

function thinkingMs(steps: readonly ChatStepView[], now: number): number {
  let ms = 0;
  for (const step of steps) {
    if (step.kind !== "thinking") continue;
    if ((step.phase === "running" || step.phase === "pending") && step.completedAt === undefined) {
      if (step.startedAt !== undefined) ms += Math.max(0, now - step.startedAt);
    } else if (step.thinkingDurationMs !== undefined) {
      ms += Math.max(0, step.thinkingDurationMs);
    } else if (step.completedAt !== undefined && step.startedAt !== undefined) {
      ms += Math.max(0, step.completedAt - step.startedAt);
    }
  }
  return ms;
}

function liveThinkingText(steps: readonly ChatStepView[], now: number): string | null {
  const ms = thinkingMs(steps, now);
  if (ms < MIN_CLOCK_MS) return null;
  const seconds = Math.max(1, Math.round(ms / 1000));
  return seconds < 60
    ? uiText("chat.collapse.thinkingSeconds", { seconds })
    : uiText("chat.collapse.thinkingMinutes", {
        minutes: Math.floor(seconds / 60),
        seconds: seconds % 60
      });
}

/** The call's target as its step names it: the live activity, else the subtitle. */
function callTarget(step: ChatStepView): string {
  return (step.activity ?? step.subtitle)?.trim() ?? "";
}

/** A running call in one line: its label in the running form, then its target. */
export function runningCallLine(call: ChatStepView): string {
  const target = callTarget(call);
  return target ? `${runningLabel(call)} ${target}` : runningLabel(call);
}

/** The call that is up: the last one that runs, else the last one still waiting its turn. */
export function currentCall(steps: readonly ChatStepView[]): ChatStepView | undefined {
  const calls = steps.filter((step) => step.kind === "tool" && isRunning(step.phase));
  return calls.findLast((step) => step.phase === "running") ?? calls.at(-1);
}

/**
 * What a live group's header says right now: the running call's line, else the
 * thought's clock; null when nothing runs (the header then keeps its summary).
 */
export function liveGroupLine(steps: readonly ChatStepView[], now: number): string | null {
  const call = currentCall(steps);
  if (call) return runningCallLine(call);
  const thinking = steps.some((step) => step.kind === "thinking" && isRunning(step.phase));
  return thinking ? (liveThinkingText(steps, now) ?? uiText("chat.thinking.thinking")) : null;
}

/** A live group's line, and its steps: shut, it also carries the stops of their commands. */
export interface LiveGroupLine {
  text: string;
  steps: readonly ChatStepView[];
}

export function liveGroup(steps: readonly ChatStepView[], now: number): LiveGroupLine | null {
  const text = liveGroupLine(steps, now);
  return text ? { text, steps } : null;
}

/**
 * The header title of a group the runtime gave neither headline nor chips: the lone call's own
 * title and target, the duration of a thought-only group, else the step count.
 */
export function groupFallbackTitle(steps: readonly ChatStepView[], now: number): string {
  const tools = steps.filter((step) => step.kind === "tool");
  const only = tools.length === 1 ? tools[0] : undefined;
  if (only && only.title.trim()) {
    const target = callTarget(only);
    return target ? `${only.title.trim()} ${target}` : only.title.trim();
  }
  if (tools.length === 0) {
    const seconds = Math.round(thinkingMs(steps, now) / 1000);
    if (seconds < 1) return uiText("chat.thinking.thought");
    return seconds < 60
      ? uiText("chat.collapse.thoughtSeconds", { seconds })
      : uiText("chat.collapse.thoughtMinutes", {
          minutes: Math.floor(seconds / 60),
          seconds: seconds % 60
        });
  }
  return uiText("chat.turn.steps", { count: steps.length });
}

/** The group's header parts; `steps` are its steps in rail order, `now` drives the running thought's clock. */
export function groupHeader(
  group: TurnGroupView,
  steps: readonly ChatStepView[],
  now: number
): GroupHeader {
  let runningThoughtLabel: string | null = null;
  const chips = group.chips.map((chip) => {
    if (chip.phrase.key === THINKING_CHIP_KEY) {
      runningThoughtLabel = liveThinkingText(steps, now) ?? chip.text;
    }
    return { key: chip.phrase.key, text: chip.text, failed: chip.failed === true };
  });
  return {
    headline: group.headlineText?.trim() || undefined,
    chips,
    runningThoughtLabel,
    stepCount: steps.length
  };
}

/** Icon for the collapsed header (Swift `summaryIconName`). */
export function exploreCollapseIcon(
  steps: readonly ChatStepView[]
): "memory" | "web" | "write" | "read" | "mcp" | "tool" {
  if (steps.some((step) => step.icon === "write")) return "write";
  if (steps.some((step) => step.icon === "read" || step.icon === "image")) return "read";
  if (steps.some((step) => step.icon === "web" || step.icon === "search")) return "web";
  if (
    steps.some(
      (step) => step.icon === "mcp" || (step.toolName?.toLowerCase().startsWith("mcp_") ?? false)
    )
  ) {
    return "mcp";
  }
  if (steps.some((step) => step.kind === "thinking")) return "memory";
  return "tool";
}

/** `aggregateDiffStats`: the +/- of the steps the runtime marks `countsInDiff`, summed for a group header. */
export function aggregateDiffStats(steps: readonly ChatStepView[]): {
  additions: number;
  deletions: number;
} {
  let additions = 0;
  let deletions = 0;
  for (const step of steps) {
    if (!step.countsInDiff) continue;
    additions += step.additions ?? 0;
    deletions += step.deletions ?? 0;
  }
  return { additions, deletions };
}
