/**
 * Deep-research round continuation — one controller for stop vs continue.
 *
 * Industry pattern (RAAC / semantic early-stop): hard budget + quality floor +
 * novelty/saturation signal; the gap planner is advisory, not a sole stop gate.
 * A premature {"done": true} or a failed planner reply must not end the run
 * while explicit min_sources / min_confidence floors are unmet, and planner
 * queries that only repeat covered ground (or rounds that stop yielding new
 * sources) end it instead of spending the round budget.
 */

import type { ResearchConfidence } from "../../web/web-research-confidence.js";

import { truncate } from "../../../utils/text-utils.js";
export type ResearchStopWhen = "saturated" | "sources" | "confidence" | "both";

export interface ResearchRoundTargets {
  minSources: number;
  minConfidence: number;
  stopWhen: ResearchStopWhen;
}

export interface GapPlannerReply {
  done?: boolean;
  queries?: string[];
  /** Aspects of the request the findings do not answer yet, as the planner names them. */
  uncovered?: string[];
}

/**
 * The gap planner's corrected framing of the topic, when the user's request
 * or the findings show the paraphrased topic rests on a wrong assumption.
 */
export function gapReframe(parsed: unknown, currentTopic: string): string | null {
  if (!parsed || typeof parsed !== "object") return null;
  const raw = (parsed as { reframe?: unknown }).reframe;
  if (typeof raw !== "string") return null;
  const reframe = raw.replace(/\s+/g, " ").trim().slice(0, 300);
  if (reframe.length < 3 || normalizeQueryKey(reframe) === normalizeQueryKey(currentTopic)) {
    return null;
  }
  return reframe;
}

/**
 * Topic- and language-neutral research angles for rounds the gap planner did
 * not steer. They vary the evidence through search operators and the year,
 * never through appended words: an English "criticism statistics" suffix
 * turned a Japanese topic into a mixed-language query. Angles in words are
 * the gap planner's job, in the topic's language.
 */
const FOLLOW_UP_ANGLES: Array<(topic: string, focus: string, year: number) => string> = [
  (topic, focus) => (focus ? `${topic} ${focus}` : `${topic} filetype:pdf`),
  (topic, _focus, year) => `${topic} ${year}`,
  (topic) => `${topic} filetype:pdf`,
  (topic, _focus, year) => `${topic} ${year} filetype:pdf`
];

/** Rounds in a row without one new source before the run counts as saturated. */
export const STALE_ROUND_LIMIT = 2;

/**
 * `min_sources` / `min_confidence` are FLOORS: the run keeps researching at
 * least until they are met (the gap planner's "done" cannot end it earlier).
 * They never end a run by themselves — a model that asks for "at least 15
 * sources" means a minimum, and a run that stopped the moment it had 15 cut a
 * thorough request short. Stopping as soon as floors are met is an explicit
 * choice: `stop_when`.
 */
export function parseResearchRoundTargets(args: Record<string, unknown>): ResearchRoundTargets {
  const minSourcesRaw = Number(args.min_sources ?? args.minSources);
  const minSources = Number.isFinite(minSourcesRaw) ? Math.max(0, Math.floor(minSourcesRaw)) : 0;
  const minConfidenceRaw = Number(args.min_confidence ?? args.minConfidence);
  const minConfidence = Number.isFinite(minConfidenceRaw)
    ? Math.max(0, Math.min(1, minConfidenceRaw))
    : 0;
  const stopWhenRaw = typeof args.stop_when === "string" ? args.stop_when.trim() : "";
  const stopWhen: ResearchStopWhen =
    stopWhenRaw === "sources" || stopWhenRaw === "confidence" || stopWhenRaw === "both"
      ? stopWhenRaw
      : "saturated";
  return { minSources, minConfidence, stopWhen };
}

/** A floor from the tool args is still unmet — the run must not end on "done". */
export function researchQualityFloorPending(
  targets: ResearchRoundTargets,
  sourceCount: number,
  confidenceScore: number
): boolean {
  return (
    (targets.minSources > 0 && sourceCount < targets.minSources) ||
    (targets.minConfidence > 0 && confidenceScore < targets.minConfidence)
  );
}

/** Explicit `stop_when`: end the run as soon as the named floors are met. */
export function researchEarlyExitEligible(
  targets: ResearchRoundTargets,
  sourceCount: number,
  confidenceScore: number
): boolean {
  const sourcesMet = targets.minSources > 0 && sourceCount >= targets.minSources;
  const confidenceMet = targets.minConfidence > 0 && confidenceScore >= targets.minConfidence;
  if (targets.stopWhen === "sources") return sourcesMet;
  if (targets.stopWhen === "confidence") return confidenceMet;
  if (targets.stopWhen === "both") return sourcesMet && confidenceMet;
  return false;
}

export function gapDoneAllowed(
  targets: ResearchRoundTargets,
  sourceCount: number,
  confidenceScore: number
): boolean {
  return !researchQualityFloorPending(targets, sourceCount, confidenceScore);
}

function nonEmptyStrings(value: unknown): string[] {
  return Array.isArray(value)
    ? value
        .filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0)
        .map((entry) => entry.trim().slice(0, 200))
    : [];
}

/**
 * The gap reply as one record: the decoding grammar requires `done` and
 * `queries` together, so a `done` that comes with queries or with aspects
 * still uncovered keeps both — the decision weighs them, not the flag alone.
 */
export function asGapPlannerReply(parsed: unknown): GapPlannerReply | null {
  if (!parsed || typeof parsed !== "object") return null;
  const record = parsed as Record<string, unknown>;
  const queries = nonEmptyStrings(record.queries);
  const uncovered = nonEmptyStrings(record.uncovered);
  if (record.done !== true && !Array.isArray(record.queries) && uncovered.length === 0) {
    return null;
  }
  return {
    ...(record.done === true ? { done: true } : {}),
    queries,
    ...(uncovered.length > 0 ? { uncovered } : {})
  };
}

/**
 * One key per search: case, quotes, spacing and word order do not change what
 * an engine is asked, so reordered queries share a key. Every token counts,
 * numbers and model names included (`M5` and `M4` are different searches).
 */
function normalizeQueryKey(query: string): string {
  return query
    .trim()
    .toLowerCase()
    .replace(/["'“”„]/g, "")
    .split(/\s+/)
    .filter(Boolean)
    .sort()
    .join(" ");
}

/**
 * Queries for the user's own terms the plan declared at most this many; the
 * rest of round 1 stays the planner's angles.
 * @provenance design
 */
const MAX_USER_TERM_QUERIES = 2;

/**
 * Round-1 queries for the terms of the user's request the topic paraphrase
 * changed or dropped, as the planner declares them (`user_terms`). A term
 * counts only in the user's exact spelling (it occurs in the request), and its
 * query carries it — a guessed or misspelled name is then searched as the
 * user wrote it, and an engine that knows the real name answers with it.
 */
export function userTermQueries(plan: unknown, userRequest: string): string[] {
  if (!userRequest || !plan || typeof plan !== "object" || Array.isArray(plan)) return [];
  const declared = (plan as { user_terms?: unknown }).user_terms;
  if (!Array.isArray(declared)) return [];
  const request = userRequest.toLowerCase();
  const queries: string[] = [];
  for (const entry of declared) {
    const record = (entry ?? {}) as { term?: unknown; query?: unknown };
    const term = typeof record.term === "string" ? record.term.trim() : "";
    if (!term || !request.includes(term.toLowerCase())) continue;
    const query = typeof record.query === "string" ? truncate(record.query.trim(), 200, "") : "";
    queries.push(
      query.toLowerCase().includes(term.toLowerCase()) ? query : `${term} ${query}`.trim()
    );
  }
  return queries.slice(0, MAX_USER_TERM_QUERIES);
}

/** New sources per query run so far: what each search brought, for the gap planner. */
export function recordQueryYields(
  yields: Map<string, number>,
  roundQueries: readonly string[],
  readFrom: ReadonlyArray<{ queryIndex: number }>
): void {
  for (const query of roundQueries) if (!yields.has(query)) yields.set(query, 0);
  for (const candidate of readFrom) {
    const query = roundQueries[candidate.queryIndex];
    if (query !== undefined) yields.set(query, (yields.get(query) ?? 0) + 1);
  }
}

/** Queries not already run (or repeated within the list), order kept. */
export function freshQueries(
  queries: readonly string[],
  priorQueries: readonly string[]
): string[] {
  const seen = new Set(priorQueries.map(normalizeQueryKey));
  const out: string[] = [];
  for (const query of queries) {
    const key = normalizeQueryKey(query);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(query);
  }
  return out;
}

/** Deterministic follow-ups when the gap planner declines or says done too early. */
export function heuristicFollowUpQueries(
  topic: string,
  focus: string,
  round: number,
  priorQueries: readonly string[],
  year: number
): string[] {
  const seen = new Set(priorQueries.map(normalizeQueryKey));
  const out: string[] = [];
  const start = Math.max(0, round - 2);
  for (let offset = 0; offset < FOLLOW_UP_ANGLES.length && out.length < 4; offset++) {
    const builder = FOLLOW_UP_ANGLES[(start + offset) % FOLLOW_UP_ANGLES.length]!;
    const candidate = builder(topic, focus, year).trim().slice(0, 200);
    const key = normalizeQueryKey(candidate);
    if (!candidate || seen.has(key)) continue;
    seen.add(key);
    out.push(candidate);
  }
  return out.slice(0, 4);
}

function yieldNote(count: number | undefined): string {
  return count === undefined ? "" : ` (${count} new source${count === 1 ? "" : "s"})`;
}

export function buildGapAnalysisBrief(input: {
  topic: string;
  focus: string;
  /** The user's own words — the authority the topic paraphrases. */
  userRequest?: string;
  entity?: string;
  today: string;
  priorQueries: readonly string[];
  coverage: string;
  targets: ResearchRoundTargets;
  confidence: ResearchConfidence;
  sourceCount: number;
  /** New sources each query brought (`recordQueryYields`). */
  queryYields?: ReadonlyMap<string, number>;
  /** Topic words the run searched for and no result or page contains yet (`RunTermCorpus`). */
  unseenTerms?: readonly string[];
}): string {
  const floorLines: string[] = [];
  if (input.targets.minSources > 0) {
    floorLines.push(
      `- Source floor: ${input.sourceCount}/${input.targets.minSources} successful fetches`
    );
  }
  if (input.targets.minConfidence > 0) {
    floorLines.push(
      `- Confidence floor: ${input.confidence.score}/${input.targets.minConfidence} (${input.confidence.band})`
    );
  }
  const floorBlock =
    floorLines.length > 0
      ? [
          'Quality floors (do NOT answer {"done": true} until every listed floor is met):',
          ...floorLines,
          ""
        ].join("\n")
      : "";

  // Coverage last: the planner brief is capped from the end.
  return [
    input.userRequest ? `User's request (verbatim): ${input.userRequest}` : "",
    `Topic (assistant's paraphrase): ${input.topic}`,
    input.focus ? `Focus: ${input.focus}` : "",
    input.entity ? `Exact entity (keep verbatim in every query): ${input.entity}` : "",
    `Today: ${input.today}`,
    floorBlock,
    input.priorQueries.length > 0
      ? `Queries already run, with the new sources each brought (never repeat or rephrase them; a rephrasing of a query that brought none brings none):\n${input.priorQueries.map((query) => `- ${query}${yieldNote(input.queryYields?.get(query))}`).join("\n")}`
      : "",
    input.unseenTerms?.length
      ? `Searched for, but no search result or page contains so far: ${input.unseenTerms.join(", ")}. A misspelled or guessed name among them: correct it with "reframe" and stop searching for it.`
      : "",
    input.coverage
  ]
    .filter(Boolean)
    .join("\n");
}

export type FollowUpRoundDecision =
  | { kind: "stop" }
  | { kind: "queries"; queries: string[]; reason: "planner" | "heuristic" | "floor_retry" };

/**
 * Decide whether another search round runs after gap analysis (or planner failure).
 */
export function resolveFollowUpRoundDecision(input: {
  gapParsed: unknown;
  targets: ResearchRoundTargets;
  sourceCount: number;
  confidenceScore: number;
  topic: string;
  focus: string;
  round: number;
  priorQueries: readonly string[];
  roundAddedSources: number;
  /** Consecutive rounds (this one included) that added no new source. */
  staleRounds: number;
  year: number;
}): FollowUpRoundDecision {
  const gap = input.gapParsed ? asGapPlannerReply(input.gapParsed) : null;
  const floorPending = researchQualityFloorPending(
    input.targets,
    input.sourceCount,
    input.confidenceScore
  );

  // Saturation outranks the planner: rounds that stop yielding new sources
  // end the run unless an explicit floor still asks for more.
  if (input.staleRounds >= STALE_ROUND_LIMIT && !floorPending) return { kind: "stop" };

  const plannerQueries = freshQueries(gap?.queries ?? [], input.priorQueries).slice(0, 4);
  if (plannerQueries.length > 0) {
    return { kind: "queries", queries: plannerQueries, reason: "planner" };
  }

  // The planner named aspects it found unanswered: a "done" beside them is
  // not saturation. They are written as searchable phrases, so they become
  // the next round's queries.
  const uncoveredQueries = freshQueries(gap?.uncovered ?? [], input.priorQueries).slice(0, 4);
  if (uncoveredQueries.length > 0) {
    return { kind: "queries", queries: uncoveredQueries, reason: "planner" };
  }

  if (
    gap?.done === true &&
    gapDoneAllowed(input.targets, input.sourceCount, input.confidenceScore)
  ) {
    return { kind: "stop" };
  }

  if (input.roundAddedSources === 0 && input.sourceCount > 0 && !floorPending) {
    return { kind: "stop" };
  }

  const heuristics = heuristicFollowUpQueries(
    input.topic,
    input.focus,
    input.round,
    input.priorQueries,
    input.year
  );
  if (heuristics.length === 0) {
    return floorPending
      ? { kind: "queries", queries: [input.topic], reason: "floor_retry" }
      : { kind: "stop" };
  }

  return {
    kind: "queries",
    queries: heuristics,
    reason: floorPending && gap?.done === true ? "floor_retry" : "heuristic"
  };
}

export const DEEP_RESEARCH_MAX_TOTAL_FETCHES = 40; // @provenance contract stated to the model in the stop note ("Reached the N-page reading budget")

/**
 * Wall clock for one run. A local model digests pages serially (measured
 * ~6 min for 4 rounds); past the budget the run stops searching, skips the
 * cross-check, and reports what it read.
 * @provenance measured
 */
export const DEEP_RESEARCH_TIME_BUDGET_MS = 20 * 60 * 1000;
