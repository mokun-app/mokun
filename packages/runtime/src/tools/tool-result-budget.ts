import { graphemeCutIndex } from "../utils/text-segmentation.js";
import { toolResultScale } from "../utils/tool-call-context.js";
import { delegatedToolName } from "./tool-selectors.js";
import {
  archiveFullToolResult,
  archiveReadHint,
  transformHintForArchivedResult
} from "./tool-result-archive.js";

export const MAIN_TOOL_RESULT_HISTORY_CHAR_LIMIT = 32_000;
export const HIGH_SIGNAL_TOOL_RESULT_HISTORY_CHAR_LIMIT = 48_000;
export const NOISY_TOOL_RESULT_HISTORY_CHAR_LIMIT = 20_000;
/**
 * Retrieval tools (recall_memories, search_project_knowledge) return
 * curated snippets where every line is valuable — but a 48k HIGH_SIGNAL
 * budget would let recall_memories dump 20+ unrelated memories for a wiki
 * question. 8k is enough for ~15 compact memories; the model can request more
 * with a targeted follow-up query.
 */
export const RETRIEVAL_TOOL_RESULT_HISTORY_CHAR_LIMIT = 8_000; // @provenance design

/**
 * Per-turn cumulative budget for search-class tools (web_search,
 * recall_memories, web_collect, search_project_knowledge). When one turn
 * fires multiple search calls, each individual allocation shrinks so the
 * combined output stays within a single-tool-equivalent footprint. Without
 * this, two web_search calls at 20k each inject 40k chars into a 104k
 * context.
 */
export const SEARCH_CLASS_TURN_BUDGET_CHARS = 24_000; // @provenance design
const HIGH_SIGNAL_SUMMARY_MAX_LINES = 14;
const HIGH_SIGNAL_SUMMARY_TAIL_LINES = 6;
const HIGH_SIGNAL_SUMMARY_LINE_CHARS = 240;
const HIGH_SIGNAL_LINE_RE =
  /\b(?:error|errored|failed|failure|exception|traceback|fatal|panic|denied|permission|not found|cannot find|module not found|syntaxerror|typeerror|referenceerror|rangeerror|ebadf|eaddrinuse|eacces|enoent|npm err|pnpm err|pnpm error|yarn err|yarn error|eslint|vitest|jest|playwright|exit code|exited with code|command failed)\b/i;

export interface ToolResultHistoryOptions {
  workspaceRoot?: string;
  contextBudgetTokens?: number;
  /**
   * Characters this result may add to the next request (`toolResultRoomTokens`):
   * a ceiling beside the window-scaled class limit, for a window whose fixed
   * part already fills most of it.
   */
  roomChars?: number;
  /** Override the resolved per-call char limit (used by SearchClassTurnBudget). */
  overrideCharLimit?: number;
  /**
   * The call's arguments: a frontdoor call (`workspace_navigate`) is sized as
   * the handler it delegates to (`delegatedToolName`), not by its own name.
   */
  toolArgs?: string | Record<string, unknown>;
}

const HIGH_SIGNAL_TOOL_NAMES = new Set([
  "workspace_read",
  "workspace_quality_scan",
  "workspace_verify_project",
  "workspace_web_smoke",
  "create_inline_widget",
  "read_artifact",
  "get_artifact_craft",
  "validate_artifact",
  "create_whiteboard_artifact",
  "list_artifacts",
  "list_project_documents",
  // Already capped to MAX_NAVIGATION_HITS at the source, and every line is a
  // location the model needs verbatim to plan the edit.
  "workspace_find_references",
  // Capped at the source too, and each line is a location plus the captured
  // metavariables the model needs verbatim.
  "workspace_search_structural"
]);

/**
 * Retrieval tools: compact by nature, but must not dump unlimited results.
 * `workspace_navigate` is not listed: it is sized per mode through
 * `delegatedToolName` (knowledge → retrieval, references/structural → high
 * signal, symbol → main, diagnostics/type → the small class here).
 */
const RETRIEVAL_TOOL_NAMES = new Set([
  "recall_memories",
  "search_project_knowledge",
  "search_docs",
  // Per-file diagnostics and a hover/type answer are short by nature.
  "workspace_file_diagnostics",
  "workspace_symbol_type"
]);

const NOISY_TOOL_NAMES = new Set([
  "shell_exec",
  "shell_read",
  "shell_wait",
  "shell_stdin",
  "shell_task",
  "workspace_search",
  "web_search",
  "web_fetch",
  "web_collect",
  "web_scrape",
  "web_monitor",
  "deep_research",
  "git",
  "read_skill_file",
  // Ranked matches carry full input schemas.
  "search_mcp_tools"
]);

/**
 * Tools whose combined per-turn output is capped by
 * SEARCH_CLASS_TURN_BUDGET_CHARS. Each call's individual limit is the
 * smaller of its category limit and the remaining turn budget.
 */
const SEARCH_CLASS_TOOL_NAMES = new Set([
  "web_search",
  "web_fetch",
  "web_collect",
  "web_scrape",
  "web_monitor",
  "deep_research",
  "recall_memories",
  "search_project_knowledge",
  "search_docs"
]);

/** The char limits above are sized for the default window and scale with the live one, bounded by `toolResultScale`. */
function scaleForContextBudget(contextBudgetTokens: number | undefined): number {
  // An explicit "unknown" stays scale 1 instead of falling back to the ambient tool budget.
  return contextBudgetTokens === undefined ? 1 : toolResultScale(contextBudgetTokens);
}

function scaledLimit(base: number, scale: number): number {
  return Math.round(base * scale);
}

/** The name budgets classify by: the delegated handler for a frontdoor call. */
export function budgetToolName(
  toolName: string,
  toolArgs?: string | Record<string, unknown>
): string {
  return delegatedToolName(toolName, toolArgs);
}

export function resolveToolResultHistoryCharLimit(
  rawToolName: string,
  options: ToolResultHistoryOptions = {}
): number {
  const classLimit = resolveClassCharLimit(rawToolName, options);
  return options.roomChars === undefined ? classLimit : Math.min(classLimit, options.roomChars);
}

function resolveClassCharLimit(rawToolName: string, options: ToolResultHistoryOptions): number {
  const scale = scaleForContextBudget(options.contextBudgetTokens);
  const toolName = budgetToolName(rawToolName, options.toolArgs);

  if (RETRIEVAL_TOOL_NAMES.has(toolName)) {
    return scaledLimit(RETRIEVAL_TOOL_RESULT_HISTORY_CHAR_LIMIT, scale);
  }

  // The full result is archived either way; the model-facing head is sized like
  // other verbatim-payload tools, not like noisy shell/web output.
  if (
    HIGH_SIGNAL_TOOL_NAMES.has(toolName) ||
    toolName.startsWith("codegraph_") ||
    toolName.startsWith("mcp_")
  ) {
    return scaledLimit(HIGH_SIGNAL_TOOL_RESULT_HISTORY_CHAR_LIMIT, scale);
  }

  if (NOISY_TOOL_NAMES.has(toolName)) {
    return scaledLimit(NOISY_TOOL_RESULT_HISTORY_CHAR_LIMIT, scale);
  }

  return scaledLimit(MAIN_TOOL_RESULT_HISTORY_CHAR_LIMIT, scale);
}

/** True when a tool's output participates in per-turn search-class budget sharing. */
export function isSearchClassTool(
  toolName: string,
  toolArgs?: string | Record<string, unknown>
): boolean {
  return SEARCH_CLASS_TOOL_NAMES.has(budgetToolName(toolName, toolArgs));
}

/**
 * Per-turn cumulative budget tracker for search-class tools. Instantiate once
 * per tool-call batch (one model turn may produce multiple tool calls); call
 * `claimBudget` for each search-class result BEFORE `compactToolResultForHistory`.
 *
 * When the turn has already consumed most of the shared budget, later calls
 * get a tighter individual limit so the combined output doesn't flood the
 * context. Non-search tools are unaffected.
 */
export class SearchClassTurnBudget {
  private consumed = 0;
  private readonly totalBudget: number;

  constructor(options?: { contextBudgetTokens?: number }) {
    const scale = scaleForContextBudget(options?.contextBudgetTokens);
    this.totalBudget = scaledLimit(SEARCH_CLASS_TURN_BUDGET_CHARS, scale);
  }

  /**
   * Returns the effective char limit for this call, capped by the remaining
   * turn budget. Call `recordUsed` after compaction with the actual length.
   */
  claimBudget(
    toolName: string,
    categoryLimit: number,
    toolArgs?: string | Record<string, unknown>
  ): number {
    if (!isSearchClassTool(toolName, toolArgs)) return categoryLimit;
    const remaining = Math.max(0, this.totalBudget - this.consumed);
    return Math.min(categoryLimit, remaining);
  }

  /** Record actual chars consumed by a search-class tool result. */
  recordUsed(toolName: string, chars: number, toolArgs?: string | Record<string, unknown>): void {
    if (isSearchClassTool(toolName, toolArgs)) {
      this.consumed += chars;
    }
  }

  /** Chars remaining in the per-turn budget. */
  get remaining(): number {
    return Math.max(0, this.totalBudget - this.consumed);
  }
}

function guidanceForTool(toolName: string): string {
  if (
    toolName === "shell_exec" ||
    toolName === "shell_read" ||
    toolName === "shell_wait" ||
    toolName === "shell_stdin" ||
    toolName === "shell_task"
  ) {
    return "Use a narrower command or read a smaller task output range if more detail is needed.";
  }
  if (toolName === "workspace_read") {
    return "Paginate if more is needed: documents continue by ref (file#p=12, file#slide=5, file#Sheet!A400:F800, file#offset=N — copy the [more: …] ref); text files take a higher offset (or limit up to 2000). Do not shrink the window when output was byte-capped.";
  }
  if (toolName === "read_skill_file") {
    return "Do not page through a template or asset to reuse it: copy it with read_skill_file path + `to`, then edit the copy. offset_bytes pagination is for guidance docs; read a single targeted reference path, not every reference/* file.";
  }
  if (toolName === "recall_memories") {
    return "Narrow the query or add a category filter to recall fewer, more targeted memories.";
  }
  if (toolName === "workspace_navigate") {
    return "Narrow the query, symbol or path (or pick a more specific mode) to get fewer, more relevant hits.";
  }
  if (toolName === "search_project_knowledge") {
    return "Narrow the query term or scope to get fewer, more relevant document matches.";
  }
  if (toolName.startsWith("mcp_")) {
    return "Call the MCP tool again with a narrower query, selector, or file target if more detail is needed.";
  }
  return "Call the tool again with a narrower request if more detail is needed.";
}

function stripAnsi(text: string): string {
  return text.replace(/\x1b\[[0-9;]*m/g, "");
}

function normalizeSummaryLine(line: string): string {
  return stripAnsi(line).replace(/\s+/g, " ").trim();
}

function truncateSummaryLine(line: string): string {
  if (line.length <= HIGH_SIGNAL_SUMMARY_LINE_CHARS) return line;
  return `${line.slice(0, HIGH_SIGNAL_SUMMARY_LINE_CHARS - 15).trimEnd()} ...[truncated]`;
}

function addSummaryLine(lines: string[], seen: Set<string>, rawLine: string): void {
  if (lines.length >= HIGH_SIGNAL_SUMMARY_MAX_LINES) return;
  const line = truncateSummaryLine(normalizeSummaryLine(rawLine));
  if (!line || seen.has(line)) return;
  seen.add(line);
  lines.push(line);
}

function highSignalOutputSummary(content: string): string {
  const allLines = content.split(/\r?\n/).map(normalizeSummaryLine).filter(Boolean);
  if (allLines.length === 0) return "";

  const selected: string[] = [];
  const seen = new Set<string>();
  const highSignalLines = allLines.filter((line) => HIGH_SIGNAL_LINE_RE.test(line));

  for (const line of highSignalLines.slice(-HIGH_SIGNAL_SUMMARY_MAX_LINES)) {
    addSummaryLine(selected, seen, line);
  }

  for (const line of allLines.slice(-HIGH_SIGNAL_SUMMARY_TAIL_LINES)) {
    addSummaryLine(selected, seen, line);
  }

  if (selected.length === 0) return "";

  return [
    "",
    "",
    "High-signal output summary retained from the truncated result:",
    ...selected.map((line) => `- ${line}`)
  ].join("\n");
}

export function compactToolResultForHistory(
  toolName: string,
  content: string,
  options: ToolResultHistoryOptions = {}
): string {
  if (content.trim().length === 0) {
    return `(${toolName} completed with no output)`;
  }

  const limit = options.overrideCharLimit ?? resolveToolResultHistoryCharLimit(toolName, options);
  if (content.length <= limit) return content;

  const archive = archiveFullToolResult(toolName, content, options.workspaceRoot);
  const archiveHint = archive
    ? `${archiveReadHint(archive)}${transformHintForArchivedResult(toolName, archive.relativePath)}`
    : "";
  const summary = highSignalOutputSummary(content);
  // The wording names what is actually kept: head+tail for shell results.
  let keptShape = TAIL_KEEPING_TOOL_NAMES.has(toolName) ? "head and tail" : "first";
  const buildSuffix = (hint: string) =>
    `${summary}\n\n[Tool result truncated for model-history budget: ${toolName} returned ${content.length.toLocaleString()} characters; keeping ${keptShape} ${limit.toLocaleString()}.${hint} ${guidanceForTool(toolName)}]`;

  // Always keep some artifact head — a long archive hint must not erase content.
  const minHead = Math.min(2_048, Math.max(256, Math.floor(limit * 0.25)));
  let suffix = buildSuffix(archiveHint);
  let headBudget = limit - suffix.length;
  if (headBudget < minHead) {
    const shortHint = archive ? ` Full output archived at ${archive.relativePath}.` : "";
    suffix = buildSuffix(shortHint);
    headBudget = limit - suffix.length;
  }
  if (headBudget < minHead) {
    const minimal = `[Tool result truncated for model-history budget: ${toolName} returned ${content.length.toLocaleString()} characters.${archive ? ` Full output at ${archive.relativePath}.` : ""} ${guidanceForTool(toolName)}]`;
    const headLen = Math.max(0, Math.min(minHead, limit - minimal.length));
    return `${content.slice(0, graphemeCutIndex(content, headLen)).trimEnd()}${headLen > 0 ? "\n\n" : ""}${minimal}`;
  }

  // Shell output ends with the verdict (test summary, last error): keep the
  // tail too, not just the head.
  if (TAIL_KEEPING_TOOL_NAMES.has(toolName) && headBudget > minHead * 2) {
    const tailBudget = Math.floor(headBudget * 0.4);
    const marker = "\n…[middle omitted — head and tail kept]…\n";
    const head = content.slice(0, headBudget - tailBudget - marker.length).trimEnd();
    const tail = content.slice(-tailBudget).trimStart();
    return `${head}${marker}${tail}${suffix}`;
  }
  if (keptShape !== "first") {
    // Too small for a tail: the suffix must not claim one (it only shrinks).
    const hint = suffix.includes(archiveHint)
      ? archiveHint
      : archive
        ? ` Full output archived at ${archive.relativePath}.`
        : "";
    keptShape = "first";
    suffix = buildSuffix(hint);
  }
  return `${content.slice(0, graphemeCutIndex(content, headBudget)).trimEnd()}${suffix}`;
}

/** Tools whose verdict lives at the END of their output. */
const TAIL_KEEPING_TOOL_NAMES = new Set([
  "shell_exec",
  "shell_start",
  "shell_task",
  "shell_read",
  "shell_wait"
]);
