/**
 * Deep research — autonomous multi-round web research in ONE tool call.
 *
 * Local models are unreliable at driving long research loops turn by turn:
 * they under-search, forget to follow up on gaps, and burn a full LLM round
 * trip per step. This handler orchestrates the web stack's building blocks
 * internally:
 *
 *   plan queries → search each query → read a reading list drawn across all
 *   queries (deep-research-sources) → gap analysis → follow-up queries → …
 *   (bounded by rounds, page budget, time budget and Stop)
 *   → evidence map: key claims ↔ sources, conflicts, gaps (deep-research-evidence)
 *   → labeled sources + findings + a per-run report file.
 *
 * The MAIN model stays responsible for the final synthesis: the result hands
 * it labeled sources ([S1] … — the commit rewrite turns them into the
 * turn-wide citation numbers), the cross-checked claims, and per-source
 * findings sized to the live context budget. Planner calls are capped; failed
 * or premature planner replies fall back to heuristic follow-ups until quality
 * floors or the round budget is satisfied (deep-research-round-control).
 */

import { reportToolProgress } from "../../tool-progress.js";
import { phrase } from "../../../agent/presentation/display-catalog/render-phrase.js";
import {
  currentToolContextBudget,
  scaleToolBudget,
  toolCallAborted
} from "../../../utils/tool-call-context.js";
import { resolveToolResultHistoryCharLimit } from "../../../agent/orchestrator/tool-result-budget.js";
import { RESEARCH_NOTES_REL, writeResearchRunReport } from "../../web/web-research-ledger.js";
import { unknownErrorMessage } from "../../../utils/unknown-error.js";
import type { ResearchPlanner } from "../../web/web-digest.js";
import {
  scoreResearchConfidence,
  scoreResearchCoverage
} from "../../web/web-research-confidence.js";
import type { SearchCallOptions } from "../../web/web-search.js";
import { searchCallOptionsFromArgs } from "./web-search-handler.js";
import type { WebToolHandlerDeps } from "./web-tool-handlers-types.js";
import { anchorQueriesOnEntity } from "./deep-research-sources.js";
import {
  renderSourceFindings,
  runReportMarkdown,
  skippedNote,
  sourceLine,
  stopNote,
  type ResearchSource,
  type SkipCounts,
  type StopReason
} from "./deep-research-report.js";
import {
  buildEvidenceMap,
  evidenceCorroboration,
  markUnseenClaims,
  renderEvidenceMap,
  withoutUnusableSources,
  type EvidenceMap
} from "./deep-research-evidence.js";
import {
  askGapPlanner,
  createRunState,
  planFirstQueries,
  runSearchRound,
  type RunConfig,
  type RunState
} from "./deep-research-rounds.js";
import type { ResearchSearchSource } from "../../research-search-source.js";
import { withPageIcons } from "./web-fetch-handler.js";
import {
  freshQueries,
  parseResearchRoundTargets,
  recordQueryYields,
  researchEarlyExitEligible,
  resolveFollowUpRoundDecision,
  type ResearchRoundTargets
} from "./deep-research-round-control.js";

// Depth budget. Tuned to behave like a real "deep research" pass: keep widening
// and drilling until coverage saturates, not stop after a token first look. The
// adaptive saturation stop means easy topics still finish in 1-2 rounds and
// only genuinely rich topics spend the full budget — depth is paid for on
// demand, not up front.
export const DEEP_RESEARCH_MAX_ROUNDS = 10; // @provenance cap
const DEEP_RESEARCH_DEFAULT_ROUNDS = 6;
export const DEEP_RESEARCH_MAX_TOTAL_FETCHES = 40; // @provenance contract stated to the model in the stop note ("Reached the N-page reading budget")
const SEARCH_RESULTS_PER_QUERY = 8;
/**
 * Wall clock for one run. A local model digests pages serially (measured
 * ~6 min for 4 rounds); past the budget the run stops searching, skips the
 * cross-check, and reports what it read.
 * @provenance measured
 */
export const DEEP_RESEARCH_TIME_BUDGET_MS = 20 * 60 * 1000;
/**
 * Findings pools, shared per source by water-filling: a prefix slice of the
 * joined digests lets the first source eat the whole pool.
 * The result's pool is what the live context budget leaves after the control
 * lines, source list and evidence map; the full readings go to the run report.
 * The planner pool (Latin-character equivalents) is an input to the local
 * model's prompt: sized for the default window, scaled to the live one.
 */
const EVIDENCE_POOL_CHARS = 12_000; // @provenance derived
const RESULT_FINDINGS_FLOOR_CHARS = 1_500;
const RESULT_SAFETY_CHARS = 400;

export { renderSourceFindings } from "./deep-research-report.js";

export interface DeepResearchDeps extends WebToolHandlerDeps {
  runResearchPlanner?: ResearchPlanner;
  /**
   * The user's latest message. The model writes `topic` as a paraphrase; the
   * planner checks that paraphrase against the user's own words.
   */
  getUserRequest?: () => string | undefined;
  /** Clock seam (dates in briefs, the time budget). */
  now?: () => Date;
  /** Read-only integrations the chat may search beside the web (`research-search-source.ts`). */
  researchSearchSources?: () => readonly ResearchSearchSource[];
}

/**
 * The result's control lines, sources and evidence. They come first: if the
 * history plane still has to shorten the result, it keeps the head.
 */
function resultHead(input: {
  roundsRun: number;
  sources: readonly ResearchSource[];
  skipped: SkipCounts;
  confidenceLine: string;
  stopReason: StopReason | null;
  topic: string;
  workingTopic: string;
  fullFindings: string;
  unseen: readonly string[];
  evidenceBlock: string;
}): string {
  const { roundsRun, sources, skipped, confidenceLine, stopReason, topic, workingTopic } = input;
  const { fullFindings, unseen, evidenceBlock } = input;
  return [
    `Deep research complete: ${roundsRun} round(s), ${sources.length} sources read${skippedNote(skipped)}.`,
    confidenceLine,
    ...(stopReason
      ? [stopNote(stopReason, DEEP_RESEARCH_TIME_BUDGET_MS, DEEP_RESEARCH_MAX_TOTAL_FETCHES)]
      : []),
    ...(workingTopic !== topic
      ? [
          `Framing corrected during research: the sources and the user's request define the subject as “${workingTopic}”, not “${topic}”. Later rounds researched the corrected framing — answer on it and say so.`
        ]
      : []),
    `${fullFindings} These sources are already read: never web_fetch them again; workspace_read the report for more detail.`,
    ...(unseen.length > 0 ? [unseenNote(unseen)] : []),
    "Next: synthesize the answer for the user from this result. Cite inline with the source labels below, e.g. [S1] or [S2, S5]; where sources conflict, say so and give both sides. An aspect listed under “Not covered by any source” has no source here: say it stays open, never fill it from memory. A report written to a file ends with the source list below (label, title, link), so every label it cites resolves; the answer in chat cites inline and carries no list, since the interface shows the sources. Do not run more searches unless the user asks a follow-up.",
    "",
    "Sources:",
    ...sources.map(sourceLine),
    ...(evidenceBlock ? ["", evidenceBlock] : []),
    "",
    "Key findings per source (trimmed to a fair share each):"
  ].join("\n");
}

/** The result line for topic words none of the run's pages or search results contain. */
function unseenNote(unseen: readonly string[]): string {
  return `Searched for, but no search result and no page read contains: ${unseen.join(", ")}. A name among them is likely misspelled or guessed: say it could not be verified and state nothing about it as fact.`;
}

/**
 * One cross-check over every source read (the evidence map), then the sources
 * it judged to hold nothing on the topic dropped and the rest renumbered —
 * before the list is labeled for the model, counted, or written to the report.
 */
async function crossCheckSources(
  planner: ResearchPlanner | undefined,
  sources: readonly ResearchSource[],
  input: { topic: string; focus: string; userRequest: string; today: string; ended: boolean }
): Promise<{
  sources: ResearchSource[];
  map: EvidenceMap | null;
  uncheckedReason?: string;
  dropped: number;
}> {
  let map: EvidenceMap | null = null;
  let uncheckedReason: string | undefined;
  if (!planner) uncheckedReason = "no cross-check model";
  else if (sources.length < 2) uncheckedReason = "fewer than two sources";
  else if (input.ended) uncheckedReason = "the run ended first";
  else {
    reportToolProgress({
      activity: phrase("progress.cross_checking", { count: sources.length })
    });
    const result = await buildEvidenceMap(planner, {
      topic: input.topic,
      focus: input.focus,
      ...(input.userRequest ? { userRequest: input.userRequest } : {}),
      today: input.today,
      findings: renderSourceFindings(
        sources,
        new Map(sources.map((source) => [source.url, source.excerpt])),
        scaleToolBudget(EVIDENCE_POOL_CHARS)
      ),
      labels: sources.map((_, index) => `S${index + 1}`)
    });
    map = result.map;
    uncheckedReason = result.failure;
  }
  const usable = withoutUnusableSources(sources, map);
  return { ...usable, ...(uncheckedReason ? { uncheckedReason } : {}) };
}

interface DeepResearchArgs {
  topic: string;
  focus: string;
  entity: string;
  maxRounds: number;
  roundTargets: ResearchRoundTargets;
  searchOptions: SearchCallOptions;
}

/** The call's arguments, bounded; null without a topic. */
function parseDeepResearchArgs(args: Record<string, unknown>): DeepResearchArgs | null {
  const topic = typeof args.topic === "string" ? args.topic.trim().slice(0, 500) : "";
  if (!topic) return null;
  const roundsRaw = Number(args.max_rounds);
  const filters = searchCallOptionsFromArgs(args);
  return {
    topic,
    focus: typeof args.focus === "string" ? args.focus.trim().slice(0, 500) : "",
    entity: typeof args.entity === "string" ? args.entity.trim().slice(0, 120) : "",
    maxRounds: Number.isFinite(roundsRaw)
      ? Math.max(1, Math.min(DEEP_RESEARCH_MAX_ROUNDS, Math.floor(roundsRaw)))
      : DEEP_RESEARCH_DEFAULT_ROUNDS,
    roundTargets: parseResearchRoundTargets(args),
    searchOptions: { ...filters, maxResults: filters.maxResults ?? SEARCH_RESULTS_PER_QUERY }
  };
}

/** Round 1 queries: the planner's, or a heuristic spread without one. */
async function firstRoundQueries(cfg: RunConfig, topic: string): Promise<string[]> {
  let queries = (await planFirstQueries(cfg, topic)) ?? [];
  if (queries.length === 0) {
    queries = [topic, `${topic} overview facts`, `${topic} criticism problems`];
  }
  return anchorQueriesOnEntity(freshQueries(queries, []), cfg.entity);
}

/** Search and read round after round until coverage saturates or a budget ends the run. */
async function runRounds(
  state: RunState,
  cfg: RunConfig,
  firstQueries: string[],
  maxRounds: number,
  timeUp: () => boolean
): Promise<void> {
  let queries = firstQueries;
  for (let round = 1; round <= maxRounds; round++) {
    if (toolCallAborted()) {
      state.stopReason = "cancelled";
      break;
    }
    if (timeUp()) {
      state.stopReason = "time";
      break;
    }
    const pageBudget = DEEP_RESEARCH_MAX_TOTAL_FETCHES - state.pagesUsed;
    if (pageBudget <= 0) {
      state.stopReason = "page_budget";
      break;
    }
    state.roundsRun = round;
    const { roundQueries, roundAddedSources, readFrom } = await runSearchRound(
      round,
      pageBudget,
      queries,
      state,
      cfg
    );
    recordQueryYields(state.queryYields, roundQueries, readFrom);
    state.staleRounds = roundAddedSources === 0 ? state.staleRounds + 1 : 0;

    const coverage = scoreResearchCoverage({ sources: state.sources });
    if (researchEarlyExitEligible(cfg.roundTargets, state.sources.length, coverage.score)) break;
    if (round >= maxRounds) break;
    if (toolCallAborted() || timeUp()) continue;

    const gapParsed = await askGapPlanner(round, state, cfg, coverage);
    const followUp = resolveFollowUpRoundDecision({
      gapParsed,
      targets: cfg.roundTargets,
      sourceCount: state.sources.length,
      confidenceScore: coverage.score,
      topic: state.workingTopic,
      focus: cfg.focus,
      round,
      priorQueries: state.priorQueries,
      roundAddedSources,
      staleRounds: state.staleRounds,
      year: cfg.year
    });
    if (followUp.kind === "stop") break;
    queries = anchorQueriesOnEntity(followUp.queries, cfg.entity);
    if (queries.length === 0) break;
  }
}

/** The run report file, and the result line that names where the full findings are. */
async function writeFindingsReport(
  workspaceRoot: string,
  deps: DeepResearchDeps,
  state: RunState,
  cfg: RunConfig,
  topic: string,
  confidenceLine: string,
  evidenceBlock: string
): Promise<string> {
  const notesPath =
    typeof deps.researchNotesPath === "string" && deps.researchNotesPath.trim()
      ? deps.researchNotesPath.trim()
      : undefined;
  let reportRel: string | null = null;
  try {
    reportRel = await writeResearchRunReport({
      workspaceRoot,
      topic,
      markdown: runReportMarkdown({
        topic,
        focus: cfg.focus,
        entity: cfg.entity,
        today: cfg.today,
        queries: state.priorQueries,
        sources: state.sources,
        confidenceLine,
        evidence: evidenceBlock,
        ...(state.workingTopic !== topic ? { reframedTo: state.workingTopic } : {})
      }),
      ...(notesPath ? { notesPath } : {}),
      ...(deps.checkpointManager ? { checkpointManager: deps.checkpointManager } : {})
    });
  } catch (error) {
    // The report is a convenience; the notes ledger already holds every page read.
    console.warn(`[deep-research] run report not written: ${unknownErrorMessage(error)}`);
  }
  return reportRel
    ? `Full findings: ${reportRel} — one "## S<n> · <url>" section per source, plus the evidence map.`
    : `Full findings: ${notesPath ?? RESEARCH_NOTES_REL} — one "## <url>" section per source.`;
}

/** Cross-check what was read, write the report and shape the result the main model synthesizes from. */
async function finishRun(
  workspaceRoot: string,
  deps: DeepResearchDeps,
  state: RunState,
  cfg: RunConfig,
  topic: string,
  ended: boolean
): Promise<string> {
  const { sources, skipped, workingTopic } = state;
  const checked = await crossCheckSources(cfg.planner, sources, {
    topic: workingTopic,
    focus: cfg.focus,
    userRequest: cfg.userRequest,
    today: cfg.today,
    ended
  });
  const unseen = state.corpus.unseenWords(`${workingTopic} ${cfg.focus}`, state.priorQueries);
  const evidence = markUnseenClaims(checked.map, unseen);
  const uncheckedReason = checked.uncheckedReason;
  sources.splice(0, sources.length, ...checked.sources);
  skipped.not_relevant += checked.dropped;
  const labels = sources.map((_, index) => `S${index + 1}`);
  const siteByLabel = new Map(labels.map((label, index) => [label, sources[index]!.site]));
  const findingsByUrl = new Map(sources.map((source) => [source.url, source.excerpt]));
  const confidence = scoreResearchConfidence({
    sources,
    corroboration: evidenceCorroboration(evidence, siteByLabel),
    ...(uncheckedReason ? { uncheckedReason } : {})
  });
  const confidenceLine = `Confidence: ${confidence.band} (${confidence.score}) — ${confidence.reasons.join("; ")}.`;
  const evidenceBlock = evidence ? renderEvidenceMap(evidence, siteByLabel) : "";
  const fullFindings = await writeFindingsReport(
    workspaceRoot,
    deps,
    state,
    cfg,
    topic,
    confidenceLine,
    evidenceBlock
  );

  const head = resultHead({
    roundsRun: state.roundsRun,
    sources,
    skipped,
    confidenceLine,
    stopReason: state.stopReason,
    topic,
    workingTopic,
    fullFindings,
    unseen,
    evidenceBlock
  });
  const contextBudgetTokens = currentToolContextBudget();
  const limit = resolveToolResultHistoryCharLimit(
    "deep_research",
    contextBudgetTokens !== undefined ? { contextBudgetTokens } : {}
  );
  const pool = Math.max(RESULT_FINDINGS_FLOOR_CHARS, limit - head.length - RESULT_SAFETY_CHARS);
  return withPageIcons(`${head}\n${renderSourceFindings(sources, findingsByUrl, pool)}`, sources);
}

export async function runDeepResearch(
  args: Record<string, unknown>,
  workspaceRoot: string,
  deps: DeepResearchDeps
): Promise<string> {
  const parsed = parseDeepResearchArgs(args);
  if (!parsed) {
    return JSON.stringify({ success: false, error: "deep_research requires `topic`." });
  }
  const { topic, focus, entity, maxRounds, roundTargets, searchOptions } = parsed;
  const now = deps.now ?? (() => new Date());
  const startedAt = now().getTime();
  const timeUp = () => now().getTime() - startedAt >= DEEP_RESEARCH_TIME_BUDGET_MS;
  const cfg: RunConfig = {
    workspaceRoot,
    deps,
    planner: deps.runResearchPlanner,
    focus,
    entity,
    userRequest: (deps.getUserRequest?.() ?? "").replace(/\s+/g, " ").trim().slice(0, 1_500),
    today: now().toISOString().slice(0, 10),
    year: now().getUTCFullYear(),
    searchOptions,
    roundTargets
  };
  const state = createRunState(topic);
  await runRounds(state, cfg, await firstRoundQueries(cfg, topic), maxRounds, timeUp);

  if (state.sources.length === 0) {
    const why = skippedNote(state.skipped);
    return JSON.stringify({
      success: false,
      error: entity
        ? `deep_research found no readable sources that name "${entity}"${why} — check the exact name, or try web_search directly.`
        : `deep_research found no readable sources${why} — try a rephrased topic or web_search directly.`
    });
  }
  return await finishRun(workspaceRoot, deps, state, cfg, topic, toolCallAborted() || timeUp());
}
