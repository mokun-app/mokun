import { isLossNote } from "./normalization-kinds.js";
import { asScalarString } from "../../utils/unknown-record.js";
import type { FidelityReport } from "./types.js";

/**
 * Every distinct drop reason with its indexes — the first reason alone hid
 * which blocks failed and why the rest did.
 */
function summarizeDropReasons(dropped: unknown[]): string {
  const byReason = new Map<string, number[]>();
  for (const item of dropped) {
    const record = item as { reason?: unknown; index?: unknown };
    const reason = typeof record.reason === "string" && record.reason ? record.reason : "omitted";
    const indexes = byReason.get(reason) ?? [];
    if (typeof record.index === "number") indexes.push(record.index);
    byReason.set(reason, indexes);
  }
  const lines = [...byReason.entries()].slice(0, 4).map(([reason, indexes]) => {
    const at = indexes.length
      ? ` [${indexes.slice(0, 12).join(", ")}${indexes.length > 12 ? ", …" : ""}]`
      : "";
    return `${reason}${at}`;
  });
  const more = byReason.size > 4 ? `; +${byReason.size - 4} other reason(s)` : "";
  return `${lines.join("; ")}${more}`;
}
import { coerceUrlArray } from "../../tools/definitions/handlers/tool-arg-utils.js";
import {
  WEB_DOMAIN_LIST_MAX,
  WEB_FANOUT_MAX_QUERIES,
  WEB_FANOUT_MAX_URLS
} from "../../tools/definitions/handlers/web-tool-handlers-types.js";
import { WORKSPACE_READ_MAX_PATHS } from "../../tools/workspace-read/result-cap.js";
import { asStringArray } from "../../tools/definitions/handlers/tool-arg-utils.js";

type ToolArgs = Record<string, unknown>;
type ParsedOutput = Record<string, unknown> | null;
type HandlerFidelity = {
  requested?: Record<string, number>;
  delivered?: Record<string, number>;
};

/** The counts a handler measured itself, when it reports them. */
function handlerFidelityOf(parsedOutput: ParsedOutput): HandlerFidelity | undefined {
  return parsedOutput?._fidelity as HandlerFidelity | undefined;
}

/** `slice_plan` remains an alias for incident fixture 01 / old traces. */
function isSlicePlanCall(toolName: string, args: ToolArgs): boolean {
  if (toolName !== "workplan" && toolName !== "slice_plan") return false;
  return toolName === "slice_plan" || args.action === "replan" || args.action === "insert_slice";
}

function measureSlicePlan(
  args: ToolArgs,
  parsedOutput: ParsedOutput,
  normalizations: string[]
): FidelityReport | undefined {
  const requested =
    args.action === "insert_slice" ? 1 : Array.isArray(args.slices) ? args.slices.length : 0;
  const next = parsedOutput?.next_state as { slices?: unknown[] } | undefined;
  const warnings = Array.isArray(parsedOutput?.warnings) ? parsedOutput.warnings : [];
  return report(
    { slices: requested },
    {
      slices:
        args.action === "insert_slice"
          ? parsedOutput?.inserted_at !== undefined
            ? 1
            : 0
          : Math.min(requested, next?.slices?.length ?? 0)
    },
    warnings.map((warning) => ({
      what: "slice pattern",
      why: String(warning),
      remedy: "use workspace-relative paths or glob patterns"
    })),
    normalizations
  );
}

function isProjectMapForbid(toolName: string, args: ToolArgs): boolean {
  const isProjectMapFrontdoor =
    toolName === "workplan" &&
    typeof args.scope === "string" &&
    args.scope.trim().toLowerCase() === "project_map";
  return (
    (toolName === "project_map" || isProjectMapFrontdoor) &&
    typeof args.action === "string" &&
    args.action.trim().toLowerCase() === "forbid"
  );
}

function measureProjectMapForbid(
  args: ToolArgs,
  parsedOutput: ParsedOutput,
  normalizations: string[]
): FidelityReport | undefined {
  const requestedPaths = Array.isArray(args.paths) ? args.paths.length : 0;
  const deliveredPaths = Array.isArray(parsedOutput?.updated) ? parsedOutput.updated.length : 0;
  return report(
    { paths: requestedPaths },
    { paths: deliveredPaths },
    requestedPaths > deliveredPaths
      ? [
          {
            what: `${requestedPaths - deliveredPaths} path(s)`,
            why: "path validation rejected or deduplicated input",
            remedy: "send valid workspace-relative paths"
          }
        ]
      : [],
    normalizations
  );
}

function measureDocumentFidelity(
  toolName: string,
  args: ToolArgs,
  parsedOutput: ParsedOutput,
  normalizations: string[]
): FidelityReport | undefined {
  const blocks = Array.isArray(args.blocks) ? args.blocks : [];
  const sheets = Array.isArray(args.sheets) ? args.sheets : [];
  const requestedTables =
    toolName === "create_spreadsheet"
      ? sheets.length
      : blocks.filter((block) =>
          Boolean(block && typeof block === "object" && (block as Record<string, unknown>).table)
        ).length;
  const warning = typeof parsedOutput?.warning === "string" ? parsedOutput.warning : "";
  const handlerFidelity = handlerFidelityOf(parsedOutput);
  const requested = handlerFidelity?.requested ?? {
    tables: requestedTables,
    blocks: blocks.length,
    sheets: sheets.length
  };
  const omittedFromWarning = /OMITTED/i.test(warning);
  const delivered = handlerFidelity?.delivered ?? {
    tables: omittedFromWarning && requestedTables > 0 ? 0 : requestedTables,
    blocks: blocks.length,
    sheets: sheets.length
  };
  const droppedList = Array.isArray(parsedOutput?.dropped) ? parsedOutput.dropped : [];
  const narrowedUnits = Object.entries(requested)
    .filter(([key, count]) => (delivered[key] ?? count) < count)
    .map(([key, count]) => ({
      what: `${count - (delivered[key] ?? 0)} ${key}`,
      why:
        key === "tables" && warning
          ? warning
          : droppedList.length > 0
            ? summarizeDropReasons(droppedList)
            : "invalid or capped document input was omitted",
      remedy:
        key === "tables"
          ? "send columns as strings and rows as cell arrays"
          : "re-send the listed items fixed as each reason says (mode patch/append, or a follow-up edit of the same file)"
    }));
  return report(requested, delivered, narrowedUnits, normalizations);
}

function measurePresentationFidelity(
  args: ToolArgs,
  parsedOutput: ParsedOutput,
  normalizations: string[]
): FidelityReport | undefined {
  const slides = Array.isArray(args.slides) ? args.slides.length : 0;
  const handlerFidelity = handlerFidelityOf(parsedOutput);
  const deliveredSlides =
    handlerFidelity?.delivered?.slides ??
    (typeof parsedOutput?.slide_count === "number"
      ? parsedOutput.slide_count
      : typeof parsedOutput?.slides === "number"
        ? parsedOutput.slides
        : slides);
  return report(
    handlerFidelity?.requested ?? { slides },
    handlerFidelity?.delivered ?? { slides: deliveredSlides },
    deliveredSlides < slides
      ? [
          {
            what: `${slides - deliveredSlides} slide(s)`,
            why: "invalid or capped slide input was omitted",
            remedy: "send valid slide objects within schema limits"
          }
        ]
      : [],
    normalizations
  );
}

function measureWhiteboardFidelity(
  args: ToolArgs,
  parsedOutput: ParsedOutput,
  normalizations: string[]
): FidelityReport | undefined {
  const board = args.whiteboard;
  const frames = Array.isArray(board)
    ? board.length
    : Array.isArray((board as Record<string, unknown> | undefined)?.frames)
      ? ((board as Record<string, unknown>).frames as unknown[]).length
      : 0;
  const handlerFidelity = handlerFidelityOf(parsedOutput);
  const deliveredCount =
    handlerFidelity?.delivered?.frames ??
    (typeof parsedOutput?.frames === "number" ? parsedOutput.frames : frames);
  return report(
    handlerFidelity?.requested ?? { frames },
    handlerFidelity?.delivered ?? { frames: deliveredCount },
    deliveredCount < frames
      ? [
          {
            what: `${frames - deliveredCount} frames`,
            why: "invalid or capped artifact input was omitted",
            remedy: "send valid artifact JSON within schema limits"
          }
        ]
      : [],
    normalizations
  );
}

function measureWebCollectFidelity(
  args: ToolArgs,
  parsedOutput: ParsedOutput,
  normalizations: string[]
): FidelityReport | undefined {
  const urls = Array.isArray(args.urls) ? args.urls.length : 0;
  const fetched =
    typeof parsedOutput?.fetched === "number"
      ? parsedOutput.fetched
      : Array.isArray(parsedOutput?.results)
        ? parsedOutput.results.length
        : urls;
  return report(
    { urls },
    { urls: fetched },
    fetched < urls
      ? [
          {
            what: `${urls - fetched} url(s)`,
            why: "fetch failed or was capped",
            remedy: "retry failed URLs or reduce the batch"
          }
        ]
      : [],
    normalizations
  );
}

function measureRunAnalysisFidelity(
  args: ToolArgs,
  parsedOutput: ParsedOutput,
  normalizations: string[]
): FidelityReport | undefined {
  const outputs = Array.isArray(args.outputs) ? args.outputs.length : 0;
  const produced =
    typeof parsedOutput?.produced === "number"
      ? parsedOutput.produced
      : Array.isArray(parsedOutput?.outputs)
        ? parsedOutput.outputs.length
        : outputs;
  return report(
    { outputs },
    { outputs: produced },
    produced < outputs
      ? [
          {
            what: `${outputs - produced} output(s)`,
            why: "analysis omitted a declared output",
            remedy: "declare only outputs the analysis can produce"
          }
        ]
      : [],
    normalizations
  );
}

function measureWorkspaceReplaceFidelity(
  args: ToolArgs,
  parsedOutput: ParsedOutput,
  normalizations: string[]
): FidelityReport | undefined {
  const requested =
    typeof parsedOutput?.edits_requested === "number"
      ? parsedOutput.edits_requested
      : Array.isArray(args.edits)
        ? args.edits.length
        : args.old_string !== undefined
          ? 1
          : 0;
  const delivered =
    typeof parsedOutput?.edits_applied === "number" ? parsedOutput.edits_applied : 0;
  const strategyNorms = replaceStrategyNormalizations(parsedOutput?.strategy);
  return report(
    { edits: requested },
    { edits: delivered },
    delivered < requested
      ? [
          {
            what: `${requested - delivered} edit(s)`,
            why:
              typeof parsedOutput?.failed_index === "number" &&
              typeof parsedOutput?.edits_applied === "number" &&
              parsedOutput.edits_applied > 0
                ? `batch stopped at edits[${parsedOutput.failed_index}]; ${parsedOutput.edits_applied} earlier edit(s) already landed`
                : typeof parsedOutput?.failed_index === "number"
                  ? `batch failed at edits[${parsedOutput.failed_index}]; nothing was written`
                  : "a failed first edit applies zero changes",
            remedy:
              typeof parsedOutput?.edits_applied === "number" && parsedOutput.edits_applied > 0
                ? "retry only the failed index with suggested_old_string (or a fresh targeted read) — do not resubmit the hunks that already landed"
                : "paste suggested_old_string from the error (or re-copy from workspace_read), fix the failing index, then resubmit"
          }
        ]
      : [],
    [...normalizations, ...strategyNorms]
  );
}

/** Tools whose fidelity compares what the call asked for with what its handler reported. */
const OUTPUT_FIDELITY: Readonly<
  Record<
    string,
    (
      args: ToolArgs,
      parsedOutput: ParsedOutput,
      normalizations: string[]
    ) => FidelityReport | undefined
  >
> = {
  create_presentation: measurePresentationFidelity,
  create_whiteboard_artifact: measureWhiteboardFidelity,
  web_collect: measureWebCollectFidelity,
  run_analysis: measureRunAnalysisFidelity,
  workspace_replace: measureWorkspaceReplaceFidelity
};

export function measureToolFidelity(
  toolName: string,
  args: Record<string, unknown>,
  parsedOutput: Record<string, unknown> | null,
  normalizations: string[]
): FidelityReport | undefined {
  if (isSlicePlanCall(toolName, args)) return measureSlicePlan(args, parsedOutput, normalizations);
  if (isProjectMapForbid(toolName, args)) {
    return measureProjectMapForbid(args, parsedOutput, normalizations);
  }
  if (toolName === "create_document" || toolName === "create_spreadsheet") {
    return measureDocumentFidelity(toolName, args, parsedOutput, normalizations);
  }
  const fromOutput = OUTPUT_FIDELITY[toolName];
  if (fromOutput) return fromOutput(args, parsedOutput, normalizations);
  const fromArguments = ARGUMENT_FIDELITY[toolName]?.(args, normalizations);
  if (fromArguments) return fromArguments;
  return normalizations.length > 0 ? report({}, {}, [], normalizations) : undefined;
}

/** web_fetch in its page-reading mode (collect / scrape delegate elsewhere). */
function webFetchReadsPages(args: Record<string, unknown>): boolean {
  const mode = asScalarString(args.mode ?? args.action, "fetch")
    .trim()
    .toLowerCase();
  return mode === "" || mode === "fetch";
}

/** Non-`simple` cascade strategies are reported as named normalizations. */
function replaceStrategyNormalizations(strategy: unknown): string[] {
  if (typeof strategy !== "string" || !strategy.trim()) return [];
  const norms: string[] = [];
  for (const part of strategy.split("+")) {
    const name = part.trim();
    if (!name || name === "simple") continue;
    norms.push(`replace_strategy:${name}`);
  }
  return norms;
}

function report(
  requested: Record<string, number>,
  delivered: Record<string, number>,
  dropped: FidelityReport["dropped"],
  normalizations: string[]
): FidelityReport | undefined {
  const narrowed = Object.entries(requested).some(
    ([key, count]) => (delivered[key] ?? count) < count
  );
  const lossy = normalizations.some(isLossNote);
  if (!narrowed && dropped.length === 0 && !lossy) return undefined;
  return { requested, delivered, dropped, normalizations: [...new Set(normalizations)] };
}

/** What one web_fetch read of the pages it named: at most WEB_FANOUT_MAX_URLS. */
function measureWebFetchFidelity(
  args: Record<string, unknown>,
  normalizations: string[]
): FidelityReport | undefined {
  if (!webFetchReadsPages(args)) return undefined;
  const requested = new Set([
    ...coerceUrlArray(args.urls, Number.MAX_SAFE_INTEGER),
    ...coerceUrlArray(args.url, Number.MAX_SAFE_INTEGER)
  ]).size;
  const delivered = Math.min(requested, WEB_FANOUT_MAX_URLS);
  return report(
    { urls: requested },
    { urls: delivered },
    delivered < requested
      ? [
          {
            what: `${requested - delivered} url(s)`,
            why: `one web_fetch reads at most ${WEB_FANOUT_MAX_URLS} URLs; the first ${WEB_FANOUT_MAX_URLS} were read`,
            remedy: "fetch the remaining URLs in another call"
          }
        ]
      : [],
    normalizations
  );
}

/** What one workspace_read opened of the files it named: at most WORKSPACE_READ_MAX_PATHS. */
function measureWorkspaceReadFidelity(
  args: Record<string, unknown>,
  normalizations: string[]
): FidelityReport | undefined {
  const paths = asStringArray(args.paths, Number.MAX_SAFE_INTEGER).length;
  if (paths <= WORKSPACE_READ_MAX_PATHS) return undefined;
  return report(
    { paths },
    { paths: WORKSPACE_READ_MAX_PATHS },
    [
      {
        what: `${paths - WORKSPACE_READ_MAX_PATHS} of ${paths} paths`,
        why: `one workspace_read opens at most ${WORKSPACE_READ_MAX_PATHS} files; the first ${WORKSPACE_READ_MAX_PATHS} were read`,
        remedy: "read the remaining files in another call"
      }
    ],
    normalizations
  );
}

/** Tools whose fidelity follows from their arguments alone (a cap on what one call runs). */
const ARGUMENT_FIDELITY: Readonly<
  Record<
    string,
    (args: Record<string, unknown>, normalizations: string[]) => FidelityReport | undefined
  >
> = {
  web_fetch: measureWebFetchFidelity,
  web_search: measureWebSearchFidelity,
  workspace_read: measureWorkspaceReadFidelity
};

/** What one web_search call ran of what it named: queries and filter domains are capped. */
function measureWebSearchFidelity(
  args: Record<string, unknown>,
  normalizations: string[]
): FidelityReport | undefined {
  const requested: Record<string, number> = {};
  const delivered: Record<string, number> = {};
  const dropped: FidelityReport["dropped"] = [];
  const capped = (unit: string, count: number, cap: number, remedy: string, why: string): void => {
    if (count <= cap) return;
    requested[unit] = count;
    delivered[unit] = cap;
    dropped.push({ what: `${count - cap} of ${count} ${unit}`, why, remedy });
  };
  const queries = new Set([
    ...asStringArray(args.query, 1),
    ...asStringArray(args.queries, Number.MAX_SAFE_INTEGER)
  ]).size;
  capped(
    "queries",
    queries,
    WEB_FANOUT_MAX_QUERIES,
    "send the remaining queries in a second web_search call",
    `one web_search runs at most ${WEB_FANOUT_MAX_QUERIES} queries; the first ${WEB_FANOUT_MAX_QUERIES} ran, the rest were not run`
  );
  for (const key of ["allowed_domains", "blocked_domains"]) {
    capped(
      key,
      asStringArray(args[key], Number.MAX_SAFE_INTEGER).length,
      WEB_DOMAIN_LIST_MAX,
      "repeat the call with the remaining domains if they matter",
      `at most ${WEB_DOMAIN_LIST_MAX} domains are applied per filter; the first ${WEB_DOMAIN_LIST_MAX} were used`
    );
  }
  return report(requested, delivered, dropped, normalizations);
}
