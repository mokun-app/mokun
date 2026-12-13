/**
 * The user's find in page (not the agent's `find`, which lists elements): the
 * visible text of the page, of its open shadow roots and of every frame that
 * takes up room (including frames in another process) is searched for a
 * phrase, every hit is marked with the CSS Custom Highlight API and the
 * current one is scrolled to the middle of the view, its frames scrolled into
 * view with it.
 *
 * Contract
 * - Matching folds case and accents with `foldForMatch`, so it works in every
 *   script. A hit may span text nodes of one block (a word in `<b>` inside a
 *   sentence); a block boundary (any box that is not inline) ends a match.
 *   Closed shadow roots and `display: none` / `content-visibility` hidden
 *   parts are not searched.
 * - Marking runs in an isolated world of each frame and changes no DOM node: the
 *   highlights live in the document's highlight registry under two names of
 *   this module, the page's own highlights stay, and one adopted style sheet
 *   gives the two names a colour. Navigation drops them with the document.
 * - The hits of all frames form one ordered list (main frame first, then frames
 *   in document order): `next` / `previous` step through it (wrapping) while the
 *   query is the same, a new query starts at the first (`previous`: the last)
 *   hit; `clear` removes the marks. A frame that goes away or does not answer
 *   during a search is skipped. The answer's `current` counts from 1 and is 0
 *   without hits.
 */

import type { Page } from "playwright";
import { foldForMatch } from "../../utils/text-segmentation.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { openFindFrames, type FindFrame } from "./browser-pane-find-frames.js";
import { CLEAR_MARKS, COLLECT, MARK } from "./browser-pane-find-script.js";
import { findHits, type FindPiece, type FindSegment } from "./browser-pane-find-text.js";

export type BrowserPaneFindDirection = "next" | "previous" | "clear";

export interface BrowserPaneFindInPageResult {
  count: number;
  current: number;
}

/**
 * Most characters of page text read per frame and most hits marked per search.
 * @provenance cap
 */
const FIND_TEXT_MAX_CHARS = 4_000_000;
/** @provenance cap */
const FIND_HITS_MAX = 5_000;

const states = new WeakMap<Page, { query: string; index: number }>();

async function readSegments(frame: FindFrame): Promise<FindSegment[]> {
  const raw = await frame.evaluate<Array<[string, number, number]>>(COLLECT(FIND_TEXT_MAX_CHARS));
  return raw.map(([text, collapse, breakBefore]) => ({
    text,
    collapse: collapse === 1,
    breakBefore: breakBefore === 1
  }));
}

/** Runs `work` on a frame; a frame that fails is skipped, except the main frame (the first). */
async function onFrame<T>(site: string, at: number, work: () => Promise<T>, empty: T): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (at === 0) throw error;
    noteSuppressedError(site, error, "probe");
    return empty;
  }
}

export async function findInPage(
  page: Page,
  query: string,
  direction: BrowserPaneFindDirection
): Promise<BrowserPaneFindInPageResult> {
  const { frames, close } = await openFindFrames(page);
  try {
    return await search(page, frames, query, direction);
  } finally {
    close();
  }
}

async function search(
  page: Page,
  frames: readonly FindFrame[],
  query: string,
  direction: BrowserPaneFindDirection
): Promise<BrowserPaneFindInPageResult> {
  const needle = foldForMatch(query.trim());
  if (direction === "clear" || !needle) {
    states.delete(page);
    for (const [at, frame] of frames.entries()) {
      await onFrame("browser-pane-find-in-page.clear", at, () => frame.evaluate(CLEAR_MARKS), null);
    }
    return { count: 0, current: 0 };
  }
  const perFrame: FindPiece[][][] = [];
  let remaining = FIND_HITS_MAX;
  for (const [at, frame] of frames.entries()) {
    const hits = await onFrame(
      "browser-pane-find-in-page.frame",
      at,
      async () => findHits(await readSegments(frame), needle, remaining),
      []
    );
    remaining -= hits.length;
    perFrame.push(hits);
  }
  const count = perFrame.reduce((sum, hits) => sum + hits.length, 0);
  const previous = states.get(page);
  let index = 0;
  if (count > 0 && previous?.query === needle) {
    index = (previous.index + (direction === "next" ? 1 : -1) + count) % count;
  } else if (count > 0 && direction === "previous") {
    index = count - 1;
  }
  states.set(page, { query: needle, index });
  let offset = 0;
  for (const [at, frame] of frames.entries()) {
    const hits = perFrame[at]!;
    const local = index >= offset && index < offset + hits.length ? index - offset : -1;
    await onFrame(
      "browser-pane-find-in-page.mark",
      at,
      async () => {
        await frame.evaluate(MARK(hits, local));
        if (local >= 0) await frame.reveal();
      },
      undefined
    );
    offset += hits.length;
  }
  return { count, current: count > 0 ? index + 1 : 0 };
}
