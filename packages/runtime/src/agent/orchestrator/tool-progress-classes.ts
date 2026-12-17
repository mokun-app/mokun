/**
 * One vocabulary for “what kind of tool progress is this?”.
 *
 * Parallel per-call-site Sets drift apart; predicates here are the only
 * classification surface for momentum, turn-efficiency, and momentum signals.
 */

import { toolCallWritesFiles, toolClosesTurn } from "../../tools/tool-effects.js";
import { isToolError } from "./tool-executor.js";
import { parseNormalizedToolArguments } from "../../tools/tool-arg-normalize.js";
import { workplanCallChangesPlan, WORKPLAN_TOOL_NAME } from "../workplan/tool.js";

/**
 * Tools that look at the workspace without changing it — the explore budget
 * and the turn-efficiency advisor both count them. Every locate tool belongs
 * here, `search_project_knowledge` and `workspace_search_structural` included:
 * a stricter sibling budget would put the tools the harness most wants used
 * on the tightest leash. CodeGraph tools match by name (any server prefix).
 */
const WORKSPACE_DISCOVERY_TOOL_NAMES = [
  "workspace_read",
  "workspace_read_skeleton",
  "workspace_read_symbol",
  "workspace_reduce",
  "workspace_search",
  "workspace_search_structural",
  "search_project_knowledge",
  "workspace_glob",
  "workspace_ls",
  "workspace_find_references",
  "workspace_navigate",
  "workspace_pwd",
  "project_map"
] as const;

const CODEGRAPH_TOOL_MARKER = "codegraph";

const RESEARCH_TOOL_NAMES = [
  "web_search",
  "web_fetch",
  "web_collect",
  "web_scrape",
  "web_monitor",
  "deep_research",
  "web_research_ledger"
] as const;

/** Shell that mutates or runs work — both count as efficiency progress. */
const SHELL_PROGRESS_TOOL_NAMES = ["shell_exec", "shell_start", "shell_task"] as const;

/** Durable plan updates — silence research-burst, but do not inflate momentum. */
const PLAN_PROGRESS_TOOL_NAMES = ["update_todo_list", WORKPLAN_TOOL_NAME] as const;

/** Verify tools arm productive-turn momentum (recovery progress), not efficiency “produced”. */
const VERIFY_PROGRESS_TOOL_NAMES = ["workspace_verify_project"] as const;

const WORKSPACE_DISCOVERY = new Set<string>(WORKSPACE_DISCOVERY_TOOL_NAMES);
const RESEARCH = new Set<string>(RESEARCH_TOOL_NAMES);
const SHELL_PROGRESS = new Set<string>(SHELL_PROGRESS_TOOL_NAMES);
const PLAN_PROGRESS = new Set<string>(PLAN_PROGRESS_TOOL_NAMES);
const VERIFY_PROGRESS = new Set<string>(VERIFY_PROGRESS_TOOL_NAMES);

export function isWorkspaceDiscoveryToolName(name: string): boolean {
  return WORKSPACE_DISCOVERY.has(name) || name.includes(CODEGRAPH_TOOL_MARKER);
}

/**
 * One call that looks at the workspace without changing it. `run_analysis`
 * counts only as an overview (no `code`, no `script`): with a program it
 * computes the answer, which is the work of an analysis request, not browsing.
 */
export function isWorkspaceDiscoveryCall(name: string, argumentsJson?: string): boolean {
  if (isWorkspaceDiscoveryToolName(name)) return true;
  if (name !== "run_analysis") return false;
  const args = parseNormalizedToolArguments(argumentsJson ?? "", { toolName: name });
  const has = (key: string): boolean => typeof args[key] === "string" && args[key].trim() !== "";
  return !has("code") && !has("script");
}

export function isResearchToolName(name: string): boolean {
  return RESEARCH.has(name);
}

/** One call as the progress classes read it: the arguments decide a selector frontdoor. */
interface ProgressCall {
  id: string;
  function: { name: string; arguments?: string };
}

/**
 * Something the user asked for landed (file/artifact/shell/plan). A file or
 * artifact mutation is a call whose effects row resolves to `writesFiles`: a
 * computing `run_analysis` or a plain `web_fetch` is none, a `workplan` status
 * read is no plan change.
 * Used by turn-efficiency to silence “research without output”.
 */
export function countsAsEfficiencyProgress(
  name: string,
  argumentsJson: string | undefined
): boolean {
  return (
    toolCallWritesFiles(name, argumentsJson) ||
    SHELL_PROGRESS.has(name) ||
    (PLAN_PROGRESS.has(name) && (name !== WORKPLAN_TOOL_NAME || workplanChangesPlan(argumentsJson)))
  );
}

function workplanChangesPlan(argumentsJson: string | undefined): boolean {
  return workplanCallChangesPlan(
    parseNormalizedToolArguments(argumentsJson ?? "", { toolName: WORKPLAN_TOOL_NAME })
  );
}

/**
 * Arms `recentProductiveTurnStreak` / recovery progress.
 * Plan-only updates deliberately do not inflate momentum.
 */
export function countsAsMomentumProductive(
  name: string,
  argumentsJson: string | undefined
): boolean {
  return (
    toolCallWritesFiles(name, argumentsJson) || name === "shell_exec" || VERIFY_PROGRESS.has(name)
  );
}

/**
 * A batch made progress only when a productive tool ran AND that tool's
 * result is not an error. Name-only counting kept momentum pinned during
 * all-failing shell bursts — momentum then suppressed the cycle guard and
 * silenced the nudge controls exactly while the loop was stuck. Results
 * pair by call id (same convention as recordToolResults); a call without
 * a result row stays productive (nothing contradicted it).
 */
export function batchCountsAsMomentum(
  calls: ReadonlyArray<ProgressCall>,
  results: ReadonlyArray<{ id: string; content?: string }>,
  counts: (name: string, argumentsJson: string | undefined) => boolean = countsAsMomentumProductive
): boolean {
  return calls.some((call) => {
    if (!counts(call.function.name, call.function.arguments)) return false;
    const result = results.find((row) => row.id === call.id);
    return !(result && isToolError(result.content ?? "", call.function.name));
  });
}

/**
 * The batch is nothing but succeeded presentation-only calls (`closesTurn` in
 * the effect registry): there is nothing left for the model to continue from,
 * so the text it wrote beside them is the answer. A call without a result row,
 * a failure or any other tool keeps the loop going.
 */
export function batchClosesTurn(
  calls: ReadonlyArray<{ id: string; function: { name: string } }>,
  results: ReadonlyArray<{ id: string; content?: string }>
): boolean {
  return (
    calls.length > 0 &&
    calls.every((call) => {
      const result = results.find((row) => row.id === call.id);
      return (
        toolClosesTurn(call.function.name) &&
        !!result &&
        !isToolError(result.content ?? "", call.function.name)
      );
    })
  );
}

/**
 * A batch that changed the workspace (or passed a verifier). Unlike momentum, a
 * successful `shell_exec` does not count: `ls` between two failures is exactly
 * the trivial success the failing-batch ceiling exists to see through.
 */
export function batchMadeWorkspaceProgress(
  calls: ReadonlyArray<ProgressCall>,
  results: ReadonlyArray<{ id: string; content?: string }>
): boolean {
  return batchCountsAsMomentum(
    calls,
    results,
    (name, argumentsJson) => toolCallWritesFiles(name, argumentsJson) || VERIFY_PROGRESS.has(name)
  );
}

/** QA / done-gate blocker shrink progress. */
export {
  evaluateQaBlockerProgress as evaluateInterventionFingerprintProgress,
  type QaBlockerProgress as InterventionFingerprintProgress
} from "../verification-enablement.js";

/** Explore / discovery subject-set growth progress. */
export {
  evaluateSubjectSetProgress,
  type SubjectSetProgress as InterventionSubjectSetProgress
} from "./intervention-fingerprint-budget.js";
