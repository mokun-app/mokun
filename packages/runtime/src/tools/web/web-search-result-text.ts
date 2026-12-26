import { formatToon, padToonRows } from "../../agent/presentation/formatters/toon-formatters.js";
import type { WebSearchResult } from "./web-search-types.js";

/**
 * One search as the model reads it. An empty list says why (nothing found or
 * engines unreachable) in the keys a failure uses, never a bare `[]` the model
 * reads as "no such page". With a TOON delimiter the tabular form cuts the token
 * cost of uniform result arrays roughly in half versus JSON; optional fields
 * (date, image/thumbnail URLs) are padded so a partly filled column never
 * demotes the list from the tabular form.
 */
export function webSearchResultText(
  result: WebSearchResult,
  toonDelimiter: string | undefined
): string {
  if (!result.success || !result.results) return JSON.stringify(result);
  if (result.results.length === 0) {
    return JSON.stringify({
      success: true,
      results: [],
      totalResults: 0,
      note: result.emptyNote ?? "No results."
    });
  }
  if (toonDelimiter !== undefined) return formatToon(padToonRows(result.results), toonDelimiter);
  return JSON.stringify(result.results);
}
