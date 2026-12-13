/**
 * The kind tabs' counts (pure). A count is the runtime's total for a group in
 * the last "All" answer; a kind tab asks for one group only, so the counts are
 * kept from the "All" answer of the same query and scope and stay put while a
 * tab is picked. Unknown (an older runtime, a new query): no counts.
 */

import type {
  SearchHit,
  SearchKind,
  SearchResult,
  SearchScope,
  SearchTotals
} from "./search-palette-model.js";

export interface TotalsMemory {
  query: string;
  scope: SearchScope;
  totals: SearchTotals;
  atLeast: readonly SearchHit["kind"][];
}

export interface TabCount {
  count: number;
  /** A lower bound: shown as "50+". */
  atLeast: boolean;
}

/** The memory after an answer: only an "All" answer with totals replaces it. */
export function rememberTotals(
  previous: TotalsMemory | null,
  request: { query: string; scope: SearchScope; kind: SearchKind },
  result: SearchResult
): TotalsMemory | null {
  if (request.kind !== "all") return previous;
  if (!result.totals) return null;
  return {
    query: request.query,
    scope: request.scope,
    totals: result.totals,
    atLeast: result.totalsAtLeast ?? []
  };
}

/** The count of each kind tab for this query and scope; empty when unknown. */
export function tabCounts(
  memory: TotalsMemory | null,
  query: string,
  scope: SearchScope
): Partial<Record<SearchHit["kind"], TabCount>> {
  if (!memory || memory.query !== query || memory.scope !== scope) return {};
  const counts: Partial<Record<SearchHit["kind"], TabCount>> = {};
  for (const kind of ["chat", "project", "artifact"] as const) {
    const count = memory.totals[kind];
    if (count !== undefined) counts[kind] = { count, atLeast: memory.atLeast.includes(kind) };
  }
  return counts;
}

export function tabCountLabel(count: TabCount): string {
  return count.atLeast ? `${count.count}+` : String(count.count);
}
