/**
 * The rounds of a deep-research run: plan the first queries, search and read
 * one round, and ask the gap planner what the findings still lack. The run's
 * state is one record the handler owns and these steps mutate.
 */

import { progressHostLabel, reportToolProgress } from "../../../display-catalog/tool-progress.js";
import { phrase } from "../../../display-catalog/render-phrase.js";
import type { DisplayPhrase } from "../../../contracts/presentation-types.js";
import { scaleToolBudget, toolCallAborted } from "../../../utils/tool-call-context.js";
import type { ResearchPlanner } from "../../web/web-digest.js";
import type { ResearchConfidence } from "../../web/web-research-confidence.js";
import { canonicalSourceKey } from "../../web/web-search-url-normalize.js";
import type { SearchCallOptions } from "../../web/web-search.js";
import { readWebPages } from "./web-fetch-handler.js";
import type { WebToolHandlerDeps } from "../../web/web-tool-handlers-types.js";
import { askGaps, askPlan, asQueryList, parsePlannerJson } from "./deep-research-planner.js";
import { searchQueries, selectRoundCandidates } from "./deep-research-sources.js";
import {
  renderSourceFindings,
  type ResearchSource,
  type SkipCounts,
  type StopReason
} from "./deep-research-report.js";
import { RunTermCorpus } from "./deep-research-term-support.js";
import {
  buildGapAnalysisBrief,
  gapReframe,
  recordQueryYields,
  userTermQueries,
  type ResearchRoundTargets
} from "./deep-research-round-control.js";

/** One query per angle; the planner is asked for 4-5. */
const MAX_QUERIES_PER_ROUND = 5; // @provenance cap
const MAX_FETCH_PER_ROUND = 8; // @provenance cap
/**
 * The gap planner's findings pool (Latin-character equivalents): an input to
 * the local model's prompt, sized for the default window, scaled to the live one.
 */
const GAP_POOL_CHARS = 6_000; // @provenance derived

/** What stays fixed for the whole run. */
export interface RunConfig {
  workspaceRoot: string;
  deps: WebToolHandlerDeps;
  planner: ResearchPlanner | undefined;
  focus: string;
  entity: string;
  userRequest: string;
  today: string;
  year: number;
  searchOptions: SearchCallOptions;
  roundTargets: ResearchRoundTargets;
}

/** What the run accumulates round by round. */
export interface RunState {
  /** The topic as it stands: the gap planner may correct the paraphrase (`reframe`). */
  workingTopic: string;
  seenKeys: Set<string>;
  readsPerSite: Map<string, number>;
  sources: ResearchSource[];
  skipped: SkipCounts;
  priorQueries: string[];
  corpus: RunTermCorpus;
  queryYields: Map<string, number>;
  pagesUsed: number;
  roundsRun: number;
  staleRounds: number;
  stopReason: StopReason | null;
}

export function createRunState(topic: string): RunState {
  return {
    workingTopic: topic,
    seenKeys: new Set<string>(),
    readsPerSite: new Map<string, number>(),
    sources: [],
    skipped: { not_relevant: 0, blocked: 0, failed: 0, off_entity: 0 },
    priorQueries: [],
    corpus: new RunTermCorpus(),
    queryYields: new Map<string, number>(),
    pagesUsed: 0,
    roundsRun: 0,
    staleRounds: 0,
    stopReason: null
  };
}

function goalFor(cfg: RunConfig, subject: string): string {
  return cfg.focus || `Key facts, numbers, dates, comparisons, and cited claims about: ${subject}`;
}

/** Round 1 queries: the planner's plan when there is a planner, with the user's own spelling first. */
export async function planFirstQueries(
  cfg: RunConfig,
  topic: string
): Promise<string[] | undefined> {
  if (!cfg.planner) return undefined;
  const { focus, entity, userRequest, today } = cfg;
  reportToolProgress({ activity: phrase("progress.planning_queries") });
  const planned = await askPlan(
    cfg.planner,
    [
      ...(userRequest ? [`User's request (verbatim): ${userRequest}`] : []),
      `Topic (assistant's paraphrase; preserve proper nouns exactly): ${topic}`,
      ...(focus ? [`Focus: ${focus}`] : []),
      ...(entity ? [`Exact entity (keep verbatim in every query): ${entity}`] : []),
      `Today: ${today}`
    ].join("\n")
  );
  const plan = planned ? parsePlannerJson(planned) : null;
  // The user's own spelling is searched first: the paraphrase may have guessed at it.
  return [...userTermQueries(plan, userRequest), ...asQueryList(plan, MAX_QUERIES_PER_ROUND)];
}

/** Rail line for a search fan-out: the first query, then how many more ran with it. */
function searchingActivity(round: number, queries: string[]): DisplayPhrase {
  return phrase("progress.round_searching", {
    round,
    query: queries[0] ?? "",
    more: Math.max(0, queries.length - 1)
  });
}

/**
 * Search the round's queries, pick pages across them and read those. Returns
 * how many sources the round added.
 */
export async function runSearchRound(
  round: number,
  pageBudget: number,
  queries: string[],
  state: RunState,
  cfg: RunConfig
): Promise<{ roundQueries: string[]; roundAddedSources: number; readFrom: ReadFrom }> {
  const { seenKeys, readsPerSite, sources, skipped } = state;
  const roundQueries = queries.slice(0, MAX_QUERIES_PER_ROUND);
  reportToolProgress({ activity: searchingActivity(round, roundQueries) });
  const perQuery = await searchQueries(roundQueries, cfg.searchOptions, cfg.deps);
  state.priorQueries.push(...roundQueries);
  state.corpus.addSearchResults(perQuery);

  const selection = selectRoundCandidates({
    perQuery,
    seenKeys,
    readsPerSite,
    limit: Math.min(MAX_FETCH_PER_ROUND, pageBudget),
    entity: cfg.entity,
    relevanceText: `${state.workingTopic} ${cfg.focus}`
  });
  skipped.off_entity += selection.offEntity;
  if (selection.picked.length === 0 || toolCallAborted()) {
    return { roundQueries, roundAddedSources: 0, readFrom: [] };
  }

  for (const candidate of selection.picked) seenKeys.add(candidate.key);
  state.pagesUsed += selection.picked.length;
  const hosts = Array.from(
    new Set(selection.picked.map((source) => progressHostLabel(source.url)))
  );
  reportToolProgress({
    activity: phrase("progress.round_reading", {
      round,
      count: selection.picked.length,
      hosts: `${hosts.slice(0, 3).join(", ")}${hosts.length > 3 ? ", …" : ""}`
    })
  });
  // Later rounds chase specific gaps: the digest reads for those, too.
  const goal =
    round === 1
      ? goalFor(cfg, state.workingTopic)
      : `${goalFor(cfg, state.workingTopic)}\nThis round looks for: ${roundQueries.join("; ")}`;
  const reads = await readWebPages(
    cfg.workspaceRoot,
    selection.picked.map((candidate) => candidate.url),
    goal,
    withoutPageDigests(cfg.deps)
  );
  const added: ResearchSource[] = [];
  reads.forEach((read, index) => {
    state.corpus.add(read.page?.content);
    const candidate = selection.picked[index]!;
    seenKeys.add(canonicalSourceKey(read.finalUrl));
    if (read.status !== "read") {
      skipped[read.status] += 1;
      return;
    }
    added.push({
      url: candidate.url,
      title: read.title ?? candidate.title,
      site: candidate.site,
      ...(candidate.publishedAt ? { publishedAt: candidate.publishedAt } : {}),
      ...(read.favicon ? { favicon: read.favicon } : {}),
      excerpt: read.excerpt
    });
    readsPerSite.set(candidate.site, (readsPerSite.get(candidate.site) ?? 0) + 1);
  });
  sources.push(...added);
  if (added.length > 0) {
    reportToolProgress({ actions: added.map((source) => `${source.title} — ${source.url}`) });
  }
  return {
    roundQueries,
    roundAddedSources: added.length,
    readFrom: selection.picked.filter((_, index) => reads[index]?.status === "read")
  };
}

type ReadFrom = Parameters<typeof recordQueryYields>[2];

/**
 * The run reads pages by their passages, never through a model digest. It
 * reads dozens of pages, and a digest is one completion of the chat's own
 * model per page on its one slot; the cross-check reads the findings anyway,
 * and a digest written toward the goal can state the goal's guesses as page
 * facts. Without the digester a page keeps the passage selection
 * (`web-fetch-digest.ts`).
 */
function withoutPageDigests<T extends { summarizeWebContent?: unknown }>(
  deps: T
): Omit<T, "summarizeWebContent"> {
  const { summarizeWebContent: _digest, ...reader } = deps;
  return reader;
}

/**
 * Ask the gap planner what the findings still lack; a reframed topic replaces
 * the working one. Null when there is no planner or it said nothing usable.
 */
export async function askGapPlanner(
  round: number,
  state: RunState,
  cfg: RunConfig,
  coverage: ResearchConfidence
): Promise<unknown> {
  if (!cfg.planner) return null;
  const { sources, workingTopic } = state;
  reportToolProgress({
    activity: phrase("progress.round_coverage", { round, count: sources.length })
  });
  const findings = renderSourceFindings(
    sources,
    new Map(sources.map((source) => [source.url, source.excerpt])),
    scaleToolBudget(GAP_POOL_CHARS)
  );
  const gap = await askGaps(
    cfg.planner,
    buildGapAnalysisBrief({
      topic: workingTopic,
      focus: cfg.focus,
      ...(cfg.userRequest ? { userRequest: cfg.userRequest } : {}),
      ...(cfg.entity ? { entity: cfg.entity } : {}),
      today: cfg.today,
      priorQueries: state.priorQueries,
      coverage: [
        `Sources so far:\n${sources.map((source) => `- ${source.title} (${source.url})`).join("\n")}`,
        `Findings so far (trimmed per source):\n${findings}`
      ].join("\n\n"),
      targets: cfg.roundTargets,
      confidence: coverage,
      sourceCount: sources.length,
      queryYields: state.queryYields,
      unseenTerms: state.corpus.unseenWords(`${workingTopic} ${cfg.focus}`, state.priorQueries)
    })
  );
  const gapParsed = gap ? parsePlannerJson(gap) : null;
  const reframe = gapReframe(gapParsed, workingTopic);
  if (reframe) {
    state.workingTopic = reframe;
    reportToolProgress({ activity: phrase("progress.round_reframing", { round, reframe }) });
  }
  return gapParsed;
}
