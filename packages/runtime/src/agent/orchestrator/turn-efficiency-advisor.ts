/**
 * Two ways a run burns turns without moving: never batching, and researching
 * without ever building.
 *
 * Examples: an interactive app issuing 86 of 86 turns with exactly one tool
 * call — 86 sequential provider round-trips where independent reads could have
 * travelled together — or a research-heavy run opening with 13 consecutive
 * `web_search` calls before the first file exists.
 *
 * Neither is an error, so neither may block. Both are patterns only visible
 * across turns, which is why they live here and not in a per-call guard: a
 * single read-only turn is normal, six in a row is a habit worth naming.
 *
 * Emits structured advisories (`RunControlState`) — never free-form `[SYSTEM:…]`
 * recovery prose. Callers register via `setStructuredRunControl`.
 *
 * Outcome window: batching fires at the stagnant limit when the
 * unique read-subject set stays ≤1 (or subjects are unknown), and later when
 * the window is still expanding. Research stays quiet once any efficiency
 * progress tool has landed. Tool classes live in `tool-progress-classes.ts`.
 */

import { hasControlMomentum, type ControlMomentumState } from "./control-arbitration.js";
import type { RunControlState } from "./phases/types.js";
import {
  countsAsEfficiencyProgress,
  isWorkspaceDiscoveryCall,
  isResearchToolName
} from "./tool-progress-classes.js";
import { resolveWorkspaceReadSeek } from "../../tools/workspace-read-seek-policy.js";
import {
  pagerReadTargets,
  looksLikeShellFileReadCommand
} from "../../tools/shell-file-read-policy.js";
import { splitShellCommandSegments } from "../../tools/shell-command-segments.js";
import { parseNormalizedToolArguments } from "../../tools/tool-arg-normalize.js";

/**
 * Single-call read-only turns in a row before advising when the read window is
 * stagnant (≤1 unique subject) or when subjects are unknown.
 */
const SINGLE_READ_STAGNANT_LIMIT = 3;
/**
 * Even when each turn covers a *new* path, serial single-reads still burn
 * round-trips — advise later than the stagnant case.
 */
const SINGLE_READ_EXPANDING_LIMIT = 6;
/** Consecutive research turns with nothing produced yet. */
const RESEARCH_BURST_LIMIT = 6;

export interface TurnEfficiencyState {
  consecutiveSingleReadTurns: number;
  /** Subjects seen during the current single-read streak (empty = unknown/absent). */
  streakReadSubjects: string[];
  /**
   * False when any turn in the streak omitted `readSubjects` — treat as stagnant
   * class (legacy threshold). True only when every turn supplied subjects.
   */
  streakHasSubjectTelemetry: boolean;
  consecutiveResearchTurns: number;
  producedAnything: boolean;
  batchingAdvised: boolean;
  researchAdvised: boolean;
}

export function createTurnEfficiencyState(): TurnEfficiencyState {
  return {
    consecutiveSingleReadTurns: 0,
    streakReadSubjects: [],
    streakHasSubjectTelemetry: true,
    consecutiveResearchTurns: 0,
    producedAnything: false,
    batchingAdvised: false,
    researchAdvised: false
  };
}

export type TurnEfficiencyAdvisory = Extract<RunControlState, { kind: "advisory" }>;

const BATCHING_ADVISORY: TurnEfficiencyAdvisory = {
  kind: "advisory",
  family: "optimization_nudge",
  summary:
    "[TURN EFFICIENCY: batch reads] Your last few turns each made a single read-only call. " +
    "Every turn is a full model round-trip, so independent lookups cost far more separately than together.",
  requiredNextAction:
    "issue the reads you already know you need in ONE turn (several tool calls in the same response run in parallel)",
  forbiddenPatterns: ["one read-only tool call per turn when more lookups are already known"],
  exitCondition: "a multi-call read batch, a write, or a final answer"
};

const RESEARCH_ADVISORY: TurnEfficiencyAdvisory = {
  kind: "advisory",
  family: "optimization_nudge",
  summary:
    "[TURN EFFICIENCY: research without output] You have run several searches in a row without producing anything yet. " +
    "Research is preparation, not progress.",
  requiredNextAction:
    "write down what you have — a file, a plan entry, or a first implementation — then search only for what that step needs; if the task is a question, answer with what you have",
  forbiddenPatterns: ["open-ended search bursts with no deliverable"],
  exitCondition: "a producing tool call or a durable plan/todo update"
};

export interface TurnEfficiencyObserveOptions {
  loopCtx?: ControlMomentumState;
  /**
   * Paths / queries touched by this turn's read-only tools. When omitted, the
   * advisor treats the streak as stagnant (legacy threshold behaviour).
   */
  readSubjects?: readonly string[];
  /** The deliverable is the text answer (`TaskHarnessContext.researchOnly`): research is the work, not a prelude. */
  answerIsDeliverable?: boolean;
}

/**
 * Extract path/query subjects from tool-call arguments for outcome checks.
 * Best-effort — missing/unparseable args yield an empty list.
 *
 * Read windows (offset/limit/anchor_line) are part of the subject so paginating
 * a file is new exploration; only the same file + same line window counts as a
 * reread. Empty results fail open at the stagnant-budget owner.
 */
export function extractReadSubjectsFromToolCalls(
  calls: ReadonlyArray<{ name: string; arguments?: string }>
): string[] {
  const out: string[] = [];
  for (const call of calls) {
    const args = parseNormalizedToolArguments(call.arguments ?? "", { toolName: call.name });
    if (call.name === "shell_exec" || call.name === "shell_start") {
      const command = typeof args.command === "string" ? args.command : "";
      if (command && looksLikeShellFileReadCommand(command)) {
        for (const segment of splitShellCommandSegments(command)) {
          const targets = pagerReadTargets(segment);
          if (targets) out.push(...targets);
        }
      }
      continue;
    }
    if (!isWorkspaceDiscoveryCall(call.name, call.arguments)) continue;
    out.push(...readSubjectsFromArgs(args));
  }
  return out;
}

function stringArg(args: Record<string, unknown>, key: string): string | undefined {
  const value = args[key];
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function readWindowSuffix(args: Record<string, unknown>): string {
  const seek = resolveWorkspaceReadSeek(args);
  const parts: string[] = [];
  if (seek.useIndentation) {
    const anchor = args.anchor_line;
    if (typeof anchor === "number") parts.push(`indent:${anchor}`);
  } else if (seek.offset !== undefined || typeof args.limit === "number") {
    parts.push(`slice:${seek.offset ?? 1}:${typeof args.limit === "number" ? args.limit : "def"}`);
  }
  for (const key of ["pages", "slides", "sheets"] as const) {
    const value = args[key];
    if (Array.isArray(value) && value.length > 0) {
      parts.push(`${key}:${value.filter((n) => typeof n === "number").join(",")}`);
    }
  }
  return parts.length > 0 ? `@${parts.join(":")}` : "";
}

function locatorPaths(args: Record<string, unknown>): string[] {
  const paths: string[] = [];
  const seen = new Set<string>();
  const push = (value: string): void => {
    if (seen.has(value)) return;
    seen.add(value);
    paths.push(value);
  };
  const path = stringArg(args, "path");
  if (path) push(path);
  const file = stringArg(args, "file");
  if (file) push(file);
  if (Array.isArray(args.paths)) {
    for (const entry of args.paths) {
      if (typeof entry === "string" && entry.trim()) push(entry.trim());
    }
  }
  return paths;
}

function readSubjectsFromArgs(args: Record<string, unknown>): string[] {
  const window = readWindowSuffix(args);
  const locators = locatorPaths(args);
  const queryish =
    stringArg(args, "glob") ??
    stringArg(args, "query") ??
    stringArg(args, "pattern") ??
    stringArg(args, "symbol");
  if (locators.length === 0) {
    return queryish ? [`${queryish}${window}`] : [];
  }
  const qualifier = queryish ? `#${queryish}` : "";
  return locators.map((locator) => `${locator}${qualifier}${window}`);
}

function resetSingleReadStreak(state: TurnEfficiencyState): void {
  state.consecutiveSingleReadTurns = 0;
  state.streakReadSubjects = [];
  state.streakHasSubjectTelemetry = true;
}

/** One call of the turn, as the advisor reads it (arguments decide a `run_analysis`). */
export interface TurnEfficiencyCall {
  name: string;
  arguments?: string;
  /** The harness refused the call, so nothing ran and nothing landed. */
  neverRan?: boolean;
}

/**
 * Fold one completed turn into the state and return a structured advisory when a
 * pattern has just crossed its (outcome-aware) threshold. Each advice fires at
 * most once per run.
 */
export function observeTurnEfficiency(
  state: TurnEfficiencyState,
  calls: readonly TurnEfficiencyCall[],
  options?: TurnEfficiencyObserveOptions
): TurnEfficiencyAdvisory | undefined {
  const momentumActive = hasControlMomentum(options?.loopCtx);
  const toolNames = calls.map((call) => call.name);
  if (toolNames.length === 0) {
    resetSingleReadStreak(state);
    state.consecutiveResearchTurns = 0;
    return undefined;
  }

  if (
    calls.some((call) => !call.neverRan && countsAsEfficiencyProgress(call.name, call.arguments))
  ) {
    state.producedAnything = true;
  }

  const singleReadTurn =
    calls.length === 1 && isWorkspaceDiscoveryCall(calls[0]!.name, calls[0]!.arguments);
  if (singleReadTurn) {
    state.consecutiveSingleReadTurns += 1;
    const subjects = options?.readSubjects;
    if (subjects === undefined) {
      state.streakHasSubjectTelemetry = false;
    } else {
      const seen = new Set(state.streakReadSubjects);
      for (const s of subjects) {
        if (s.length > 0 && !seen.has(s)) {
          seen.add(s);
          state.streakReadSubjects.push(s);
        }
      }
    }
  } else {
    resetSingleReadStreak(state);
  }

  const researchTurn = toolNames.every((name) => isResearchToolName(name));
  state.consecutiveResearchTurns = researchTurn ? state.consecutiveResearchTurns + 1 : 0;

  if (
    !momentumActive &&
    !options?.answerIsDeliverable &&
    !state.researchAdvised &&
    !state.producedAnything &&
    state.consecutiveResearchTurns >= RESEARCH_BURST_LIMIT
  ) {
    state.researchAdvised = true;
    return RESEARCH_ADVISORY;
  }

  // Unique ≤1 (or no telemetry) → stagnant window; unique >1 → expanding window.
  const uniqueCount = state.streakReadSubjects.length;
  const stagnantWindow = !state.streakHasSubjectTelemetry || uniqueCount <= 1;
  const stagnantCrossed =
    stagnantWindow && state.consecutiveSingleReadTurns >= SINGLE_READ_STAGNANT_LIMIT;
  const expandingCrossed =
    !stagnantWindow && state.consecutiveSingleReadTurns >= SINGLE_READ_EXPANDING_LIMIT;
  if (!momentumActive && !state.batchingAdvised && (stagnantCrossed || expandingCrossed)) {
    state.batchingAdvised = true;
    return BATCHING_ADVISORY;
  }
  return undefined;
}
