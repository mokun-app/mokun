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

import { toolCallAborted } from "../../../utils/tool-call-context.js";
import type { ResearchPlanner } from "./web-digest.js";
import { scoreResearchCoverage } from "../../web/web-research-confidence.js";
import type { SearchCallOptions } from "../../web/web-search.js";
import { searchCallOptionsFromArgs } from "./web-search-handler.js";
import type { WebToolHandlerDeps } from "../../web/web-tool-handlers-types.js";
import { anchorQueriesOnEntity } from "./deep-research-sources.js";
import { skippedNote } from "./deep-research-report.js";
import {
  askGapPlanner,
  createRunState,
  planFirstQueries,
  runSearchRound,
  type RunConfig,
  type RunState
} from "./deep-research-rounds.js";
import type { ResearchSearchSource } from "../../research-search-source.js";
import {
  freshQueries,
  parseResearchRoundTargets,
  recordQueryYields,
  researchEarlyExitEligible,
  resolveFollowUpRoundDecision,
  type ResearchRoundTargets,
  DEEP_RESEARCH_MAX_TOTAL_FETCHES,
  DEEP_RESEARCH_TIME_BUDGET_MS
} from "./deep-research-round-control.js";
import { finishRun } from "./deep-research-finish.js";

// Depth budget. Tuned to behave like a real "deep research" pass: keep widening
// and drilling until coverage saturates, not stop after a token first look. The
// adaptive saturation stop means easy topics still finish in 1-2 rounds and
// only genuinely rich topics spend the full budget — depth is paid for on
// demand, not up front.
export const DEEP_RESEARCH_MAX_ROUNDS = 10; // @provenance cap
const DEEP_RESEARCH_DEFAULT_ROUNDS = 6;

const SEARCH_RESULTS_PER_QUERY = 8;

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
