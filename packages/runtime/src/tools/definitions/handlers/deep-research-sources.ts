/**
 * Source discovery for deep_research: one search per planned query, then a
 * round's reading list drawn ACROSS the queries.
 *
 * The planner attacks a topic from several angles (official sources,
 * criticism, recency, …). Concatenating the per-query result lists and taking
 * the first N read only the first angle — its eight hits filled the round and
 * every other angle was searched for nothing. Candidates are now interleaved
 * by rank (hit 1 of every query, then hit 2, …), deduplicated by canonical
 * page identity, and spread over sites (a per-round and per-run preference
 * that relaxes when only one site has the answer, e.g. `allowed_domains`).
 *
 * Within each query, hits are read in order of source quality, not only the
 * engine's rank: the publisher class (`classifySourceHost` — official,
 * scholarly, documentation, news ahead; user-generated platforms last), the
 * subject's own site when an `entity` is named, and how much of the topic the
 * title and snippet actually address. User-generated pages are read only when
 * nothing better fills the round. Classes name kinds of publishers, never a
 * topic, so the preference holds for any subject.
 *
 * Entity anchoring is explicit: the model names the person / company /
 * product (`entity`) when the brief is about one; nothing classifies the
 * topic text.
 */

import { decodeEntities } from "../../../utils/html-to-markdown.js";
import { parseWebSearchResults } from "../../../agent/presentation/formatters/citations.js";
import type { SearchCallOptions } from "../../web/web-search.js";
import { classifySourceHost, type SourceClass } from "../../web/web-search-filters.js";
import {
  foldForMatch,
  graphemeCutIndex,
  latinEquivalentLength,
  segmentWords
} from "../../../utils/text-segmentation.js";
import { lexicalTerms } from "../../web/web-passage-select.js";
import { canonicalSourceKey, sourceSiteKey } from "../../web/web-search-url-normalize.js";
import type { WebToolHandlerDeps } from "../../web/web-tool-handlers-types.js";
import { noteSuppressedError } from "../../../utils/unknown-error.js";
import type { ResearchSearchHit, ResearchSearchSource } from "../../research-search-source.js";

import { truncate } from "../../../utils/text-utils.js";
export interface SearchCandidate {
  url: string;
  /** Canonical page identity (`canonicalSourceKey`). */
  key: string;
  /** Registrable site (`sourceSiteKey`). */
  site: string;
  title: string;
  snippet?: string;
  publishedAt?: string;
  /** Index of the query that found it, and its rank there (0-based). */
  queryIndex: number;
  rank: number;
  /** Publisher class (`classifySourceHost`); undefined for an ordinary site. */
  sourceClass?: SourceClass;
}

const CLASS_PRIOR: Record<SourceClass, number> = {
  official: 2,
  academic: 2,
  docs: 1,
  news: 1,
  community: -2
};
const PRIMARY_SITE_PRIOR = 2;
const DOCUMENT_FILE_PRIOR = 0.5;
const RELEVANCE_WEIGHT = 1.5;
const RANK_WEIGHT = 0.25;

/** Per-site reading preference; relaxed when the round would otherwise stay short. */
export const SOURCES_PER_SITE_PER_ROUND = 2;
export const SOURCES_PER_SITE_PER_RUN = 4;

/** Run every query (in parallel) and keep each query's hits in rank order. */
/** The hits of the chat's research sources for `query` (`research-search-source.ts`); a failed one adds none. */
async function sourceHits(
  sources: readonly ResearchSearchSource[],
  query: string
): Promise<ResearchSearchHit[]> {
  const perSource = await Promise.all(
    sources.map((source) =>
      source.search(query).catch((error: unknown) => {
        noteSuppressedError(`deep-research-sources.${source.id}`, error, "probe");
        return [];
      })
    )
  );
  return perSource.flat();
}

export async function searchQueries(
  queries: readonly string[],
  options: SearchCallOptions,
  deps: Pick<WebToolHandlerDeps, "webSearch"> & {
    researchSearchSources?: () => readonly ResearchSearchSource[];
  }
): Promise<SearchCandidate[][]> {
  const sources = deps.researchSearchSources?.() ?? [];
  return Promise.all(
    queries.map(async (query, queryIndex) => {
      let output = "";
      try {
        output = await deps.webSearch.search(query, options);
      } catch (error) {
        noteSuppressedError("deep-research-sources.searchQueries", error, "probe");
      }
      // A source's hits follow the web's for the same query; the reading list
      // then interleaves by rank and spreads over sites as for any hit.
      const rows: Array<{ url: string; title?: string; snippet?: string; publishedAt?: string }> = [
        ...parseWebSearchResults(output),
        ...(await sourceHits(sources, query))
      ];
      return rows.map((row, rank) => {
        const sourceClass = classifySourceHost(row.url);
        return {
          url: row.url,
          key: canonicalSourceKey(row.url),
          site: sourceSiteKey(row.url),
          ...(sourceClass ? { sourceClass } : {}),
          title: decodeEntities(row.title ?? row.url).slice(0, 160),
          ...(row.snippet ? { snippet: truncate(row.snippet, 500, "") } : {}),
          ...(row.publishedAt ? { publishedAt: row.publishedAt } : {}),
          queryIndex,
          rank
        };
      });
    })
  );
}

/** Hit 1 of every query, then hit 2 of every query, … */
export function interleaveByRank(
  perQuery: ReadonlyArray<readonly SearchCandidate[]>
): SearchCandidate[] {
  const out: SearchCandidate[] = [];
  const depth = Math.max(0, ...perQuery.map((list) => list.length));
  for (let rank = 0; rank < depth; rank++) {
    for (const list of perQuery) {
      const candidate = list[rank];
      if (candidate) out.push(candidate);
    }
  }
  return out;
}

/** The comparable words of a name or text: folded, ICU-segmented, any script. */
function foldedWords(text: string): string[] {
  return segmentWords(foldForMatch(text));
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** True when the source's title, snippet or URL names every word of `entity`. */
export function mentionsEntity(
  source: { url: string; title: string; snippet?: string },
  entity: string
): boolean {
  const required = foldedWords(entity);
  if (required.length === 0) return true;
  const available = new Set(
    foldedWords(`${source.title} ${source.snippet ?? ""} ${safeDecode(source.url)}`)
  );
  return required.every((word) => available.has(word));
}

/** Keep the entity in every query so the engine cannot drift to a namesake. */
export function anchorQueriesOnEntity(queries: readonly string[], entity: string): string[] {
  if (!entity.trim()) return [...queries];
  return queries.map((query) =>
    mentionsEntity({ url: "", title: query }, entity) ? query : anchored(entity, query)
  );
}

function anchored(entity: string, query: string): string {
  const text = `"${entity}" ${query}`;
  return text.slice(0, graphemeCutIndex(text, 200));
}

/** True when the page lives on the named entity's own site (host spells the name). */
function onEntitySite(candidate: SearchCandidate, entity: string): boolean {
  if (!entity.trim()) return false;
  let host = "";
  try {
    host = new URL(candidate.url).hostname.toLowerCase().replace(/[^a-z0-9]/g, "");
  } catch (error) {
    noteSuppressedError("deep-research-sources.onEntitySite", error, "probe");
    return false;
  }
  const compact = foldedWords(entity).join("");
  return latinEquivalentLength(compact) >= 4 && host.includes(compact);
}

/**
 * Reading-order score of one hit: publisher class, primary site, document
 * file, topic coverage of its title + snippet, and the engine's rank.
 */
export function sourceQualityScore(
  candidate: SearchCandidate,
  context: { topicTerms: readonly string[]; entity: string }
): number {
  const prior = candidate.sourceClass ? CLASS_PRIOR[candidate.sourceClass] : 0;
  const primary = onEntitySite(candidate, context.entity) ? PRIMARY_SITE_PRIOR : 0;
  const documentFile = /\.pdf(?:$|[?#])/i.test(candidate.url) ? DOCUMENT_FILE_PRIOR : 0;
  let relevance = 0;
  if (context.topicTerms.length > 0) {
    const text = new Set(lexicalTerms(`${candidate.title} ${candidate.snippet ?? ""}`));
    relevance =
      context.topicTerms.filter((term) => text.has(term)).length / context.topicTerms.length;
  }
  return (
    prior + primary + documentFile + RELEVANCE_WEIGHT * relevance - RANK_WEIGHT * candidate.rank
  );
}

/** Each query's hits in reading order (best source first). */
export function rankByQuality(
  perQuery: ReadonlyArray<readonly SearchCandidate[]>,
  context: { topicTerms: readonly string[]; entity: string }
): SearchCandidate[][] {
  return perQuery.map((list) =>
    list
      .map((candidate) => ({ candidate, score: sourceQualityScore(candidate, context) }))
      .sort((a, b) => b.score - a.score || a.candidate.rank - b.candidate.rank)
      .map((entry) => entry.candidate)
  );
}

export interface RoundSelection {
  picked: SearchCandidate[];
  /** Candidates dropped because they do not name the entity. */
  offEntity: number;
}

/**
 * The round's reading list: each query's hits in quality order, interleaved
 * across queries, new pages only, entity-true. Filled in passes — spread over
 * sites, then any non-user-generated page, then user-generated pages — so a
 * preference never leaves a slot empty when only weaker sources exist.
 */
export function selectRoundCandidates(input: {
  perQuery: ReadonlyArray<readonly SearchCandidate[]>;
  seenKeys: ReadonlySet<string>;
  readsPerSite: ReadonlyMap<string, number>;
  limit: number;
  entity: string;
  /** Topic + focus text; its terms score how directly a hit addresses the topic. */
  relevanceText?: string;
}): RoundSelection {
  const topicTerms = Array.from(new Set(lexicalTerms(input.relevanceText ?? ""))).slice(0, 12);
  const ranked = rankByQuality(input.perQuery, { topicTerms, entity: input.entity });
  const pool: SearchCandidate[] = [];
  const pooledKeys = new Set<string>();
  let offEntity = 0;
  for (const candidate of interleaveByRank(ranked)) {
    if (input.seenKeys.has(candidate.key) || pooledKeys.has(candidate.key)) continue;
    if (!mentionsEntity(candidate, input.entity)) {
      offEntity += 1;
      continue;
    }
    pooledKeys.add(candidate.key);
    pool.push(candidate);
  }

  const picked: SearchCandidate[] = [];
  const pickedKeys = new Set<string>();
  const roundPerSite = new Map<string, number>();
  const take = (candidate: SearchCandidate) => {
    picked.push(candidate);
    pickedKeys.add(candidate.key);
    roundPerSite.set(candidate.site, (roundPerSite.get(candidate.site) ?? 0) + 1);
  };
  const withinSiteCaps = (candidate: SearchCandidate) => {
    const inRound = roundPerSite.get(candidate.site) ?? 0;
    const inRun = (input.readsPerSite.get(candidate.site) ?? 0) + inRound;
    return inRound < SOURCES_PER_SITE_PER_ROUND && inRun < SOURCES_PER_SITE_PER_RUN;
  };
  const userGenerated = (candidate: SearchCandidate) => candidate.sourceClass === "community";
  const passes: Array<(candidate: SearchCandidate) => boolean> = [
    (candidate) => !userGenerated(candidate) && withinSiteCaps(candidate),
    (candidate) => !userGenerated(candidate),
    (candidate) => withinSiteCaps(candidate),
    () => true
  ];
  for (const admit of passes) {
    for (const candidate of pool) {
      if (picked.length >= input.limit) break;
      if (!pickedKeys.has(candidate.key) && admit(candidate)) take(candidate);
    }
  }
  return { picked, offEntity };
}
