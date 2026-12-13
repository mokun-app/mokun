/**
 * How many page pictures the runtime renders at once (it rasterizes in one
 * Chromium), shared by the catalog pictures and the design board.
 */

/**
 * Renders in flight at once.
 * @provenance design — the runtime rasterizes in one Chromium; a few at once keep a board filling
 * without queueing the whole design behind it.
 */
export const THUMBNAIL_PARALLEL = 3;

/** Run `task` over `items` with at most `limit` in flight; stops once `cancelled()`. */
export async function runBounded<T>(
  items: readonly T[],
  limit: number,
  task: (item: T) => Promise<void>,
  cancelled: () => boolean
): Promise<void> {
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < items.length && !cancelled()) {
      const item = items[next++]!;
      await task(item).catch(() => undefined);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}
