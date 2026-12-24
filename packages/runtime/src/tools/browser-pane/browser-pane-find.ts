/**
 * Finding elements without a whole snapshot: the `find` action answers with the
 * refs of what matches, so a long page needs no second full read.
 *
 * Contract
 * - `findOnPage` lists the elements on the active tab (frames included) that
 *   match `query.target` — `text` (free text in any language: names, visible
 *   text, values, placeholders, titles, alt texts, link targets), narrowed by
 *   `role`, a partial `name`, or a CSS `selector` (the elements it matches and
 *   what they contain); `name` alone searches by name. A target with none of
 *   these cannot be searched.
 * - Each match carries the ref the snapshot scheme assigns (`e12`, `f1e7` in a
 *   frame), so click / type / set_value accept it. Playwright resolves a ref
 *   against the newest ARIA snapshot only, and keeps an element's ref while its
 *   role and name hold; so find reads the whole page (the answer is only the
 *   matches), and after a selector-scoped read or an attribute lookup reads it
 *   once more — the refs of an earlier snapshot stay valid, none is lost.
 * - Best match first (see `browser-pane-find-rank.ts`), addressable elements
 *   ahead of passive ones, page order among equals; at most `query.limit` of
 *   them (a default sized with `scaleToolBudget`); `truncated` says there were
 *   more. Only rendered elements are in the tree, so hidden twins never appear.
 * - No match is a success with an empty list, not a failure.
 *
 * Meaning is not compared by an embedding model: loading one per call costs
 * more than the page read, and the model that asks writes the query in the
 * page's own words.
 *
 * Failure messages the model sees: "find needs a role, name, text or selector."
 * and "Invalid selector: …".
 */

import type { Frame, Page } from "playwright";
import { foldForMatch } from "../../utils/text-segmentation.js";
import { noteSuppressedError, unknownErrorMessage } from "../../utils/unknown-error.js";
import { scaleToolBudget } from "../../utils/tool-call-context.js";
import { withPaneDeadline } from "./browser-pane-deadline.js";
import {
  fieldScore,
  foldQuery,
  mergeNodes,
  parseAriaTree,
  rankNodes,
  type FindNode,
  type FindQuery,
  type RankedMatch
} from "./browser-pane-find-rank.js";
import { settleBeforeRead } from "./browser-pane-settle.js";
import type { BrowserPaneTarget } from "./browser-pane-types.js";

export interface BrowserPaneFindQuery {
  target: BrowserPaneTarget;
  limit?: number;
}

export type BrowserPaneFindMatch = RankedMatch;

export interface BrowserPaneFindResult {
  matches: BrowserPaneFindMatch[];
  truncated: boolean;
}

/**
 * Matches returned when the call names no limit, sized for the default window.
 * @provenance cap
 */
const FIND_DEFAULT_LIMIT = 12;

/**
 * Most matches one call may return, sized for the default window.
 * @provenance cap
 */
const FIND_MAX_LIMIT = 50;

/**
 * Elements a selector may scope the search to; the rest are not read.
 * @provenance cap
 */
const SELECTOR_SCOPE_MAX = 25;

/** Elements whose attributes the ARIA name may leave out when the element has content. */
const ATTRIBUTE_PROBE = "[title],[placeholder],[alt]";
interface AttributeRow {
  visible: boolean;
  values: string[];
}

function limitOf(requested: number | undefined): number {
  const max = scaleToolBudget(FIND_MAX_LIMIT);
  if (requested === undefined || !Number.isFinite(requested)) {
    return Math.min(max, scaleToolBudget(FIND_DEFAULT_LIMIT));
  }
  return Math.max(1, Math.min(max, Math.floor(requested)));
}

function textOf(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

/** The whole page (frames included) as nodes; it also makes every ref in it resolvable. */
async function readPage(page: Page): Promise<FindNode[]> {
  const raw = await withPaneDeadline("read", (timeout) =>
    page.locator("body").ariaSnapshot({ mode: "ai", timeout })
  );
  return parseAriaTree(raw);
}

function invalidSelector(error: unknown): Error {
  return new Error(`Invalid selector: ${unknownErrorMessage(error).split("\n")[0]}`);
}

/** The trees of the first elements a selector matches, one list per element. */
async function readSelected(page: Page, selector: string): Promise<FindNode[][]> {
  const trees: FindNode[][] = [];
  for (const frame of page.frames()) {
    const room = SELECTOR_SCOPE_MAX - trees.length;
    if (room <= 0) break;
    try {
      const matches = frame.locator(selector);
      const count = Math.min(await matches.count(), room);
      for (let at = 0; at < count; at++) {
        const raw = await withPaneDeadline("read", (timeout) =>
          matches.nth(at).ariaSnapshot({ mode: "ai", timeout })
        );
        trees.push(parseAriaTree(raw));
      }
    } catch (error) {
      if (frame === page.mainFrame()) throw invalidSelector(error);
      noteSuppressedError("browser-pane-find.frame-selector", error, "probe");
    }
  }
  return trees;
}

/** What a page element offers as title / placeholder / alt, and whether it is rendered. */
interface ProbedElement {
  checkVisibility?: () => boolean;
  getAttribute(name: string): string | null;
}

async function readAttributes(frame: Frame): Promise<AttributeRow[]> {
  try {
    return await frame.locator(ATTRIBUTE_PROBE).evaluateAll((elements) =>
      elements.map((element) => {
        const probed = element as ProbedElement;
        return {
          visible: probed.checkVisibility ? probed.checkVisibility() : true,
          values: ["title", "placeholder", "alt"]
            .map((name) => probed.getAttribute(name) ?? "")
            .filter(Boolean)
        };
      })
    );
  } catch (error) {
    noteSuppressedError("browser-pane-find.attributes", error, "probe");
    return [];
  }
}

/**
 * Elements whose title / placeholder / alt answers the query although their
 * ARIA name is something else (an icon button whose label is a glyph): the
 * attribute is attached to the element's node, found by reading that element.
 */
async function attributeHits(
  page: Page,
  known: readonly FindNode[],
  search: string,
  room: number
): Promise<FindNode[]> {
  const query = foldQuery(search);
  const names = new Set(known.map((node) => foldForMatch(node.name)));
  const hits: FindNode[] = [];
  for (const frame of page.frames()) {
    const rows = await readAttributes(frame);
    for (const [at, row] of rows.entries()) {
      if (hits.length >= room) return hits;
      const values = row.values.filter((value) => fieldScore(value, query) > 0);
      if (!row.visible || values.length === 0 || values.every((v) => names.has(foldForMatch(v))))
        continue;
      try {
        const raw = await withPaneDeadline("read", (timeout) =>
          frame.locator(ATTRIBUTE_PROBE).nth(at).ariaSnapshot({ mode: "ai", timeout })
        );
        const root = parseAriaTree(raw)[0];
        if (root) hits.push({ ...root, attrs: values });
      } catch (error) {
        noteSuppressedError("browser-pane-find.attribute-hit", error, "probe");
      }
    }
  }
  return hits;
}

interface SearchPlan {
  query: FindQuery;
  selector: string | undefined;
  limit: number;
}

function planOf(input: BrowserPaneFindQuery): SearchPlan {
  const { target } = input;
  const text = textOf(target.text);
  const name = textOf(target.name);
  const role = textOf(target.role);
  const selector = textOf(target.selector);
  if (!text && !name && !role && !selector) {
    throw new Error("find needs a role, name, text or selector.");
  }
  return {
    query: { ...(text ? { text } : {}), ...(name ? { name } : {}), ...(role ? { role } : {}) },
    selector,
    limit: limitOf(input.limit)
  };
}

async function selectedPool(page: Page, plan: SearchPlan, selector: string): Promise<FindNode[]> {
  const trees = await readSelected(page, selector);
  const { query } = plan;
  if (query.text || query.name || query.role) return mergeNodes(trees);
  // A selector alone lists the elements it matches, not what they contain.
  return mergeNodes(trees.map((tree) => tree.slice(0, 1)));
}

export async function findOnPage(
  page: Page,
  input: BrowserPaneFindQuery
): Promise<BrowserPaneFindResult> {
  const plan = planOf(input);
  await settleBeforeRead(page);
  const whole = await readPage(page);
  if (plan.selector) {
    const scoped = rankNodes(await selectedPool(page, plan, plan.selector), plan.query, plan.limit);
    await readPage(page);
    return scoped;
  }
  const ranked = rankNodes(whole, plan.query, plan.limit);
  const search = plan.query.text ?? plan.query.name;
  if (!search || ranked.matches.length >= plan.limit) return ranked;
  const extra = await attributeHits(page, whole, search, plan.limit - ranked.matches.length);
  if (extra.length === 0) return ranked;
  const merged = rankNodes(mergeNodes([whole, extra]), plan.query, plan.limit);
  await readPage(page);
  return merged;
}
