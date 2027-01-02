import { foldBrowserSteps } from "./browser-step-card.js";
import { isPreview } from "./preview-step.js";
import { buildFilesChangedSummary, withDiffCounts } from "./build-files-changed-summary.js";
import { stepEditsFile } from "./build-files-changed-summary.js";
import { buildTurnGroups } from "./build-turn-groups.js";
import { phrase, renderBasePhrase, textPhrase } from "../../display-catalog/render-phrase.js";
import { withoutLiveFields } from "./live-step-fields.js";
import { isDeclinedStep, isStoppedTitle } from "./tool-rail-titles.js";
import { thinkingDurationPhrase } from "./thinking-duration.js";
import type {
  DisplayPhrase,
  LiveTurnPresentation,
  TurnStepSnapshot
} from "../../contracts/presentation-types.js";
import type { TurnGroup } from "../../contracts/turn-group-types.js";

/** Finalize a live turn for persistence — no running phases remain. */
export function finalizeTurnPresentation(
  live: LiveTurnPresentation,
  terminalPhase: "completed" | "cancelled" = "completed"
): LiveTurnPresentation {
  const completedAt = Date.now();
  const steps = withDiffCounts(
    foldBrowserSteps(
      coalesceTurnSteps(live.steps.map((step) => finalizeStep(step, completedAt, terminalPhase)))
    )
  );
  const filesChanged = buildFilesChangedSummary(steps);
  return {
    turnId: live.turnId,
    startedAt: live.startedAt,
    steps,
    ...turnCollapseFields(steps),
    ...(filesChanged ? { filesChanged } : {})
  };
}

/** Merge adjacent thinking steps produced across LLM micro-turns in one user submit. */
export function coalesceTurnSteps(steps: TurnStepSnapshot[]): TurnStepSnapshot[] {
  const merged: TurnStepSnapshot[] = [];
  for (const step of steps) {
    const last = merged[merged.length - 1];
    if (step.kind === "thinking" && last?.kind === "thinking") {
      merged[merged.length - 1] = mergeThinkingSteps(last, step);
      continue;
    }
    merged.push(step);
  }
  return merged;
}

/** Thoughts hold their own text: one holding the other is its longer form, otherwise both are kept in order. */
function mergedReasoning(earlier: string | undefined, later: string | undefined): string {
  if (!earlier) return later ?? "";
  if (!later || earlier.includes(later)) return earlier;
  return later.includes(earlier) ? later : `${earlier}\n\n${later}`;
}

function mergeThinkingSteps(earlier: TurnStepSnapshot, later: TurnStepSnapshot): TurnStepSnapshot {
  const startedAt = earlier.startedAt ?? later.startedAt;
  const completedAt = later.completedAt ?? earlier.completedAt;
  const thinkingDurationMs = [earlier.thinkingDurationMs, later.thinkingDurationMs]
    .filter((value): value is number => value !== undefined)
    .reduce((sum, value) => sum + value, 0);
  const reasoning = mergedReasoning(earlier.reasoning, later.reasoning);
  return {
    ...later,
    id: earlier.id,
    reasoning,
    summary: later.summary || earlier.summary,
    phase: later.phase === "running" || earlier.phase === "running" ? "running" : later.phase,
    ...(startedAt !== undefined ? { startedAt } : {}),
    ...(completedAt !== undefined ? { completedAt } : {}),
    ...(thinkingDurationMs > 0 ? { thinkingDurationMs } : {})
  };
}

function finalizeStep(
  step: TurnStepSnapshot,
  completedAt: number,
  terminalPhase: "completed" | "cancelled"
): TurnStepSnapshot {
  // A persisted turn never carries a "doing now" line, output or target.
  const settled = withoutLiveFields(step);
  if (step.phase === "completed" || step.phase === "failed" || step.phase === "cancelled") {
    return {
      ...settled,
      ...(step.completedAt === undefined ? { completedAt: step.startedAt ?? completedAt } : {})
    };
  }
  return {
    ...settled,
    phase: terminalPhase,
    completedAt
  };
}

/** A step's own label as a phrase: its catalog title, else its title or summary as data. */
function stepLabelPhrase(step: TurnStepSnapshot): DisplayPhrase | undefined {
  const title = step.title.trim();
  if (title) {
    const fromCatalog = step.phrases?.title;
    return fromCatalog && renderBasePhrase(fromCatalog) === step.title
      ? fromCatalog
      : textPhrase(title);
  }
  const summary = step.summary.trim();
  return summary ? textPhrase(summary) : undefined;
}

/** "Searched web", "Searched web" → "Searched web, 2 times" — repeats compared by their base text. */
function collapseRepeatedLabels(labels: DisplayPhrase[]): DisplayPhrase[] {
  const ordered: Array<{ text: string; label: DisplayPhrase; count: number }> = [];
  for (const label of labels) {
    const text = renderBasePhrase(label);
    const existing = ordered.find((entry) => entry.text === text);
    if (existing) existing.count += 1;
    else ordered.push({ text, label, count: 1 });
  }
  return ordered.map((entry) =>
    entry.count === 1
      ? entry.label
      : phrase("collapse.title_repeated", { title: entry.label, count: entry.count })
  );
}

/** What the turn's tool steps did, counted by kind, with their titles. */
function countToolSteps(steps: TurnStepSnapshot[]) {
  let writeCount = 0;
  let readCount = 0;
  let searchCount = 0;
  let localSearchCount = 0;
  let webSearchCount = 0;
  let browserCount = 0;
  let otherToolCount = 0;
  let failedCount = 0;
  let cancelledCount = 0;
  let declinedCount = 0;
  const toolLabels: DisplayPhrase[] = [];
  for (const step of steps) {
    if (step.kind !== "tool") continue;
    if (step.phase === "failed") failedCount += 1;
    if (step.phase === "cancelled") {
      if (isDeclinedStep(step)) declinedCount += 1;
      else cancelledCount += 1;
    }
    const label = stepLabelPhrase(step);
    if (label) {
      toolLabels.push(
        isStoppedTitle(label)
          ? label
          : step.phase === "failed"
            ? phrase("collapse.title_failed", { title: label })
            : step.phase === "cancelled"
              ? phrase("collapse.title_cancelled", { title: label })
              : label
      );
    }
    // A preview did nothing: it is named, never counted as an edit, search or browser action.
    if (isPreview(step)) {
      otherToolCount += 1;
      continue;
    }
    switch (step.icon) {
      case "write":
        if (stepEditsFile(step)) writeCount += 1;
        else otherToolCount += 1;
        break;
      case "read":
        readCount += 1;
        break;
      case "search":
      case "web": {
        searchCount += 1;
        const isWeb =
          step.icon === "web" ||
          step.toolName === "web_search" ||
          step.toolName === "deep_research" ||
          step.title.toLowerCase().startsWith("searched web");
        if (isWeb) webSearchCount += 1;
        else localSearchCount += 1;
        break;
      }
      case "browser":
        browserCount += 1;
        break;
      default:
        otherToolCount += 1;
    }
  }
  return {
    writeCount,
    readCount,
    searchCount,
    localSearchCount,
    webSearchCount,
    browserCount,
    otherToolCount,
    failedCount,
    cancelledCount,
    declinedCount,
    toolLabels
  };
}

/**
 * Cursor-style collapse header: "Thought for Xs" + compact action counts, as
 * display-catalog phrases (joined by " · "). Never repeats the same title —
 * use "Searched web, 2 times" like "Edited 3 files".
 */
export function buildTurnCollapsePhrases(steps: TurnStepSnapshot[]): DisplayPhrase[] {
  const {
    writeCount,
    readCount,
    searchCount,
    localSearchCount,
    webSearchCount,
    browserCount,
    otherToolCount,
    failedCount,
    cancelledCount,
    declinedCount,
    toolLabels
  } = countToolSteps(steps);

  const parts: DisplayPhrase[] = [];
  const thinkingLabel = thinkingDurationPhrase(steps);
  if (thinkingLabel) parts.push(thinkingLabel);
  const totalTools = writeCount + readCount + searchCount + browserCount + otherToolCount;
  if (totalTools === 0) return parts;
  // Short turns: name tools but collapse repeats. 2+ searches always get a count.
  if (totalTools <= 3 && searchCount <= 1) {
    parts.push(...collapseRepeatedLabels(toolLabels));
    return parts;
  }
  if (writeCount > 0) parts.push(phrase("collapse.edited_files", { count: writeCount }));
  if (readCount > 0) parts.push(phrase("collapse.read_files", { count: readCount }));
  if (webSearchCount > 0) parts.push(phrase("collapse.searched_web", { count: webSearchCount }));
  if (localSearchCount > 0) {
    parts.push(phrase("collapse.searched_workspace", { count: localSearchCount }));
  }
  if (browserCount > 0) parts.push(phrase("collapse.browser_actions", { count: browserCount }));
  if (otherToolCount > 0 && writeCount + readCount + searchCount + browserCount === 0) {
    parts.push(...collapseRepeatedLabels(toolLabels));
  } else if (otherToolCount > 0) {
    parts.push(phrase("collapse.more", { count: otherToolCount }));
  }
  if (failedCount > 0) parts.push(phrase("collapse.failed_count", { count: failedCount }));
  if (cancelledCount > 0) {
    parts.push(phrase("collapse.cancelled_count", { count: cancelledCount }));
  }
  if (declinedCount > 0) parts.push(phrase("collapse.declined_count", { count: declinedCount }));
  if (parts.length <= 3) return parts;
  return [...parts.slice(0, 2), phrase("collapse.more", { count: parts.length - 2 })];
}

/** The base-language collapse header (`buildTurnCollapsePhrases`, joined by " · "). */
export function buildTurnCollapseSummary(steps: TurnStepSnapshot[]): string {
  return renderBasePhrase(buildTurnCollapsePhrases(steps));
}

/** The collapse header of a step list with the phrases it renders from, and the step groups beneath it. */
export function turnCollapseFields(steps: TurnStepSnapshot[]): {
  collapseSummary?: string;
  collapsePhrases?: DisplayPhrase[];
  groups?: TurnGroup[];
} {
  const collapsePhrases = buildTurnCollapsePhrases(steps);
  const collapseSummary = renderBasePhrase(collapsePhrases);
  const groups = buildTurnGroups(steps);
  return {
    ...(collapseSummary ? { collapseSummary, collapsePhrases } : {}),
    ...(groups.length > 0 ? { groups } : {})
  };
}
