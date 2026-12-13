/**
 * Shared hybrid retrieval fusion.
 *
 * Memory injector, recall tool and project knowledge all use Reciprocal Rank
 * Fusion with k=60 (a vector-primary + FTS-membership boost would drop
 * FTS-only hits). One module — do not invent a second search product.
 */

/**
 * Reciprocal Rank Fusion constant k=60 (Cormack, Clarke & Büttcher, SIGIR 2009); ranks here are 0-based.
 * @provenance external
 */
export const DEFAULT_RRF_K = 60;

/**
 * Score each id by RRF across ordered rank lists (best-first, rank 0).
 * Ids absent from a list contribute nothing from that list.
 */
export function fuseRrfScores(
  rankLists: ReadonlyArray<ReadonlyArray<string>>,
  k: number = DEFAULT_RRF_K
): Map<string, number> {
  const scores = new Map<string, number>();
  for (const list of rankLists) {
    for (let rank = 0; rank < list.length; rank++) {
      const id = list[rank];
      if (!id) continue;
      scores.set(id, (scores.get(id) ?? 0) + 1 / (k + rank));
    }
  }
  return scores;
}

/** RRF ids best-first. */
export function fuseRrfOrder(
  rankLists: ReadonlyArray<ReadonlyArray<string>>,
  k: number = DEFAULT_RRF_K
): string[] {
  return [...fuseRrfScores(rankLists, k).entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id);
}

/**
 * Sort candidate records by RRF over lexical + semantic id rankings.
 * Candidates missing from both lists are omitted from the score map and sort last
 * only if the caller still includes them — prefer filtering to scored ids.
 */
export function sortByRrf<T>(
  candidates: readonly T[],
  idOf: (item: T) => string,
  rankLists: ReadonlyArray<ReadonlyArray<string>>,
  k: number = DEFAULT_RRF_K
): T[] {
  const scores = fuseRrfScores(rankLists, k);
  return [...candidates].sort((a, b) => {
    const sa = scores.get(idOf(a)) ?? 0;
    const sb = scores.get(idOf(b)) ?? 0;
    return sb - sa;
  });
}
