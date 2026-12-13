/**
 * Water-filling: share one pool across several needs so small needs are met
 * in full and their unused share flows to the larger ones — instead of a
 * prefix slice where the first entry eats the whole pool. Grants are returned
 * in input order. `minGrant` guarantees every entry a floor (capped at its
 * need) even when that oversubscribes the pool.
 */
export function waterFillAllocations(
  needs: readonly number[],
  pool: number,
  minGrant = 0
): number[] {
  const grants = new Array<number>(needs.length).fill(0);
  let remaining = Math.max(0, pool);
  const order = needs.map((need, index) => ({ need: Math.max(0, need), index }));
  order.sort((a, b) => a.need - b.need);
  order.forEach((entry, position) => {
    const fairShare = Math.floor(remaining / (order.length - position));
    const floor = Math.min(entry.need, minGrant);
    const grant = Math.max(floor, Math.min(entry.need, fairShare));
    grants[entry.index] = grant;
    remaining = Math.max(0, remaining - grant);
  });
  return grants;
}
