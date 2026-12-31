import { isDeclinedStep } from "./tool-rail-titles.js";
import { phrase, renderBasePhrase, textPhrase } from "../../display-catalog/render-phrase.js";
import { isOutlineStep } from "./conversation-outline.js";
import { isPreview } from "./preview-step.js";
import { buildTurnRuns, type TurnRunsAnalysis } from "./build-turn-runs.js";
import { mcpServerLabel } from "./mcp-step-phrases.js";
import { canonicalTargetPath } from "./tool-display-target.js";
import { toolCallWritesTodoList, toolWritesFiles } from "../../tools/tool-effects.js";
import {
  hasRunningThinking,
  thinkingDurationPhrase,
  workedDurationPhrase
} from "./thinking-duration.js";
import type { StepProseKey } from "../../display-catalog/step-prose-en.js";
import type {
  DisplayPhrase,
  PresentationIcon,
  TurnStepSnapshot
} from "../../contracts/presentation-types.js";
import type { TurnGroup, TurnGroupChip } from "../../contracts/turn-group-types.js";

/**
 * Tool steps a group needs before it folds under a header. Thinking never counts: a thought plus one
 * tool stay plain rows.
 * @provenance design
 */
const MIN_TOOL_STEPS_TO_COLLAPSE = 2;

/**
 * Chips between the time chip and "+N more": the activity counts share them with the outcome chips
 * (rounds, failures), so a header never grows past five chips. One activity chip always stays.
 * @provenance design
 */
const MAX_ACTIVITY_CHIPS = 3;

type ActivityKind =
  "read" | "search" | "write" | "shell" | "git" | "artifact" | "knowledge" | "browser" | "other";

/** The chip a tool step counts under: its presentation icon, which `resolveToolPresentationIcon` already derives from the effects-plane vocabulary. */
const KIND_BY_ICON: Partial<Record<PresentationIcon, ActivityKind>> = {
  read: "read",
  search: "search",
  web: "search",
  write: "write",
  terminal: "shell",
  git: "git",
  browser: "browser",
  memory: "knowledge",
  document: "artifact"
};

/**
 * The step wrote a file. The pencil alone does not say so: a question to the user, a mail draft
 * and a follow-up carry it too, so the effects table answers for a tool of our own.
 */
export function stepEditsFile(step: TurnStepSnapshot): boolean {
  if (step.icon !== "write") return false;
  return step.targetPath !== undefined || !step.toolName || toolWritesFiles(step.toolName);
}

function classifyTool(step: TurnStepSnapshot): ActivityKind {
  if (step.icon === "write" && !stepEditsFile(step)) return "other";
  return KIND_BY_ICON[step.icon] ?? "other";
}

/** Counts of the group's settled tool steps; running and cancelled ones are not counted, nor are failures a later step retried. */
interface ActivityCounts {
  byKind: Record<ActivityKind, number>;
  byServer: Map<string, number>;
  /** Sub-agents the group started or addressed; one messaged twice counts once. */
  agents: Set<string>;
  failed: number;
  /** Calls the user said no to. */
  declined: number;
}

function countActivity(
  steps: readonly TurnStepSnapshot[],
  recovered: ReadonlySet<string>
): ActivityCounts {
  const counts: ActivityCounts = {
    byKind: {
      read: 0,
      search: 0,
      write: 0,
      shell: 0,
      git: 0,
      artifact: 0,
      knowledge: 0,
      browser: 0,
      other: 0
    },
    byServer: new Map(),
    agents: new Set(),
    failed: 0,
    declined: 0
  };
  const seenFiles = new Set<string>();
  for (const step of steps) {
    if (step.kind !== "tool") continue;
    if (step.phase === "cancelled") {
      if (isDeclinedStep(step)) counts.declined += 1;
      continue;
    }
    // An agent at work is already one the group started; its call ends only with its report.
    if (step.subAgentId && step.phase !== "failed") {
      counts.agents.add(step.subAgentId);
      continue;
    }
    if (inFlight(step)) continue;
    // The plan is the group's headline, not an edited file.
    if (step.toolName !== undefined && toolCallWritesTodoList(step.toolName)) continue;
    if (step.phase === "failed") {
      if (!recovered.has(step.id)) counts.failed += 1;
      continue;
    }
    // A preview is a step of the group, never an edit, command or server call.
    if (isPreview(step)) {
      counts.byKind.other += 1;
      continue;
    }
    const server = step.mcpServer ?? mcpServerLabel(step.toolName ?? "");
    if (server) {
      counts.byServer.set(server, (counts.byServer.get(server) ?? 0) + 1);
      continue;
    }
    const kind = classifyTool(step);
    const files = isFileKind(kind) ? stepFiles(step) : [];
    const fresh = files.filter((file) => !seenFiles.has(`${kind}:${file}`));
    for (const file of fresh) seenFiles.add(`${kind}:${file}`);
    counts.byKind[kind] += files.length > 0 ? fresh.length : 1;
  }
  return counts;
}

/** Kinds whose chip counts files ("Edited 2 files"): a file touched again is not counted again. */
function isFileKind(kind: ActivityKind): boolean {
  return kind === "read" || kind === "write" || kind === "artifact";
}

/** The files a step touched: each one of a multi-file write, else those its call names. */
function stepFiles(step: TurnStepSnapshot): string[] {
  const paths = step.fileChanges?.length
    ? step.fileChanges.map((change) => change.path)
    : (step.targetPaths ?? [step.targetPath ?? ""]);
  return [
    ...new Set(
      paths
        .map((path) => path.trim())
        .filter(Boolean)
        .map(canonicalTargetPath)
    )
  ];
}

/**
 * The activity chips in header order, edits first; past `slots` and the tools no chip names fold
 * into "+N more" or stand alone.
 */
function activityPhrases(counts: ActivityCounts, slots: number): DisplayPhrase[] {
  const { byKind } = counts;
  const ordered: Array<[number, StepProseKey]> = [
    [byKind.write, "explore.edited"],
    [byKind.read, "explore.read"],
    [byKind.search, "explore.searches"],
    [byKind.shell, "explore.commands"],
    [byKind.git, "explore.history"],
    [byKind.artifact, "explore.files"],
    [byKind.knowledge, "explore.knowledge"],
    [byKind.browser, "explore.browser"],
    [counts.agents.size, "explore.agents"]
  ];
  const chips = ordered
    .filter(([count]) => count > 0)
    .map(([count, key]) => phrase(key, { count }));
  const servers = [...counts.byServer.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  for (const [server, count] of servers) chips.push(phrase("explore.server", { server, count }));
  let unclassified = 0;
  if (byKind.other > 0 && chips.length === 0)
    chips.push(phrase("explore.steps", { count: byKind.other }));
  else unclassified = byKind.other;
  const overflow = Math.max(0, chips.length - slots) + unclassified;
  if (overflow === 0) return chips;
  return [...chips.slice(0, slots), phrase("collapse.more", { count: overflow })];
}

/**
 * The thinking chip. A thought in flight reads "Thinking…" without a clock, so the chips stay equal
 * between ticks and a client draws the running time from the step's `startedAt`.
 */
function thinkingChip(steps: readonly TurnStepSnapshot[]): DisplayPhrase | undefined {
  if (!steps.some((step) => step.kind === "thinking")) return undefined;
  return hasRunningThinking(steps) ? phrase("collapse.thinking") : thinkingDurationPhrase(steps);
}

function chip(value: DisplayPhrase, failed = false): TurnGroupChip {
  return { phrase: value, text: renderBasePhrase(value), ...(failed ? { failed: true } : {}) };
}

/** The loops' round chip: every round, and how many of them ended in a passing check. */
function roundsChip(analysis: TurnRunsAnalysis): DisplayPhrase | undefined {
  const rounds = analysis.runs.flatMap((run) => run.rounds);
  if (rounds.length === 0) return undefined;
  const checked = rounds.filter((round) => round.checked).length;
  return phrase(checked === rounds.length ? "collapse.rounds_all_checked" : "collapse.rounds", {
    count: rounds.length,
    checked
  });
}

/** "Worked 1m 52s" once nothing in the group runs, else the thinking chip. */
function timeChip(steps: readonly TurnStepSnapshot[]): DisplayPhrase | undefined {
  const worked = steps.some((step) => step.kind === "tool")
    ? workedDurationPhrase(steps)
    : undefined;
  return worked ?? thinkingChip(steps);
}

/**
 * The header chips of a step run: time, activity counts, loop rounds, and the failures no later step
 * retried, and what a Stop cut off at the end. A retried failure is no header chip: its row already says so (`recoveredStepIds`).
 */
export function buildGroupChips(
  steps: readonly TurnStepSnapshot[],
  analysis: TurnRunsAnalysis = buildTurnRuns(steps)
): TurnGroupChip[] {
  const counts = countActivity(steps, new Set(analysis.recoveredStepIds));
  const rounds = roundsChip(analysis);
  const stopped = endedStopped(steps) ? steps.filter(wasStopped).length : 0;
  const outcomes = [
    ...(rounds ? [chip(rounds)] : []),
    ...(counts.failed > 0
      ? [chip(phrase("collapse.failed_count", { count: counts.failed }), true)]
      : []),
    ...(stopped > 0 ? [chip(phrase("collapse.cancelled_count", { count: stopped }))] : []),
    ...(counts.declined > 0
      ? [chip(phrase("collapse.declined_count", { count: counts.declined }))]
      : [])
  ];
  const slots = Math.max(1, MAX_ACTIVITY_CHIPS - outcomes.length);
  const time = timeChip(steps);
  return [
    ...(time ? [chip(time)] : []),
    ...activityPhrases(counts, slots).map((value) => chip(value)),
    ...outcomes
  ];
}

/** Cut off by a Stop; a call the user said no to is settled. */
function wasStopped(step: TurnStepSnapshot): boolean {
  return step.phase === "cancelled" && !isDeclinedStep(step);
}

function endedStopped(steps: readonly TurnStepSnapshot[]): boolean {
  const last = steps.at(-1);
  return last !== undefined && wasStopped(last);
}

/** A tool step whose title is the model's own description: its title is data, not a catalog phrase. */
function isDescribed(step: TurnStepSnapshot): boolean {
  if (step.kind !== "tool" || step.title.trim() === "") return false;
  const title = step.phrases?.title;
  return title === undefined || title.key === "text";
}

function inFlight(step: TurnStepSnapshot): boolean {
  return step.phase === "running" || step.phase === "pending";
}

/**
 * The running described step's title. Once nothing runs, only a lone step's: the words for one of
 * several calls would stand for all of them, where the activity chips say what was done.
 */
function groupHeadline(steps: readonly TurnStepSnapshot[]): DisplayPhrase | undefined {
  const tools = steps.filter((step) => step.kind === "tool");
  const running = tools.filter(inFlight);
  const named = running.length > 0 || tools.length > 1 ? running : tools;
  const source = named.findLast(isDescribed);
  if (!source) return undefined;
  return source.phrases?.title ?? textPhrase(source.title);
}

function buildGroup(steps: readonly TurnStepSnapshot[], continuesPlanItem = false): TurnGroup {
  const toolSteps = steps.filter((step) => step.kind === "tool").length;
  const todo = continuesPlanItem ? undefined : steps[0]!.todo;
  const headline = todo ? textPhrase(todo.content) : groupHeadline(steps);
  const analysis = buildTurnRuns(steps);
  return {
    id: `group_${steps[0]!.id}`,
    stepIds: steps.map((step) => step.id),
    collapses: toolSteps >= MIN_TOOL_STEPS_TO_COLLAPSE,
    ...(headline ? { headline, headlineText: renderBasePhrase(headline) } : {}),
    chips: buildGroupChips(steps, analysis),
    ...(analysis.runs.length > 0 ? { runs: analysis.runs } : {}),
    ...(analysis.recoveredStepIds.length > 0
      ? { recoveredStepIds: analysis.recoveredStepIds }
      : {}),
    ...(endedStopped(steps) ? { stopped: true as const } : {}),
    ...(todo ? { todo } : {})
  };
}

function todoId(step: TurnStepSnapshot): string | undefined {
  return step.todo?.id;
}

/**
 * Split a turn's steps at its answer steps and wherever the plan item they ran under changes:
 * every run of thinking and tool steps between is a group. Outline steps (chapters, side tasks) are
 * timeline rows, so no group holds or counts them.
 */
export function buildTurnGroups(steps: readonly TurnStepSnapshot[]): TurnGroup[] {
  const groups: TurnGroup[] = [];
  let run: TurnStepSnapshot[] = [];
  let previousTodo: string | undefined;
  const flush = (): void => {
    if (run.length === 0) return;
    // Prose between the tools splits a plan item's work; its headline stays on the first part.
    const todo = todoId(run[0]!);
    groups.push(buildGroup(run, todo !== undefined && todo === previousTodo));
    previousTodo = todo;
    run = [];
  };
  for (const step of steps) {
    if (step.kind === "answer") flush();
    else if (!isOutlineStep(step)) {
      if (run.length > 0 && todoId(run[0]!) !== todoId(step)) flush();
      run.push(step);
    }
  }
  flush();
  return groups;
}
