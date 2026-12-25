/**
 * Search results are for choosing what to read; reading is `web_fetch`. One
 * shaper turns whatever snippet a backend returned (a DuckDuckGo line or a
 * multi-kilobyte Exa highlight block) into a short query-focused excerpt.
 */

import { latinEquivalentLength } from "../../utils/text-segmentation.js";
import { decodeEntities } from "../../utils/html-to-markdown.js";
import { selectGoalPassages } from "./web-passage-select.js";
import type { SearchResult } from "./web-search-types.js";

/**
 * Latin-character equivalents per result excerpt. Enough for the sentences
 * that say whether a page answers the query; it does not grow with the
 * context window because the excerpt only decides which URL to fetch, and a
 * larger window buys more results, not longer excerpts.
 * @provenance design
 */
const SEARCH_EXCERPT_CHARS = 400;

/** Character references backends escape twice (`&amp;amp;`) read as text after two passes. */
function plainText(text: string): string {
  return decodeEntities(decodeEntities(text));
}

/** One entry per page: the first hit of a URL stays, a repeat adds nothing to choose from. */
function dedupeByUrl(results: SearchResult[]): SearchResult[] {
  const seen = new Set<string>();
  return results.filter((result) => {
    const key = (result.imageUrl ?? result.url).trim().replace(/#.*$/, "").replace(/\/$/, "");
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * The results a model reads: one entry per page, text free of character
 * references, each snippet reduced to the query-relevant part within the
 * excerpt budget.
 */
export function excerptSearchResults(results: SearchResult[], query: string): SearchResult[] {
  return dedupeByUrl(results).map((hit) => {
    const title = plainText(hit.title);
    const snippet = plainText(hit.snippet);
    const result =
      title === hit.title && snippet === hit.snippet ? hit : { ...hit, title, snippet };
    if (latinEquivalentLength(result.snippet) <= SEARCH_EXCERPT_CHARS) return result;
    const excerpt = selectGoalPassages(result.snippet, query, SEARCH_EXCERPT_CHARS)
      .replace(/\s+/g, " ")
      .trim();
    return { ...result, snippet: excerpt };
  });
}
