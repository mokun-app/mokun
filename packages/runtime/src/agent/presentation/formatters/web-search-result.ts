/**
 * GUI/history summaries for web_search payloads.
 *
 * Result rows and fanout sections often contain the substring "error" inside
 * snippets (Prisma errors, TypeScript errors, …). Those must not be painted as
 * tool failures — only structured { success:false } envelopes are.
 */

import { leadingJsonText } from "../../../utils/json-in-text.js";
import { formatToon } from "./toon-formatters.js";
import { noteSuppressedError } from "../../../utils/unknown-error.js";
import { phrase, textPhrase } from "../../../display-catalog/render-phrase.js";
import type { DisplayPhrase } from "../../../contracts/presentation-types.js";
import { chromePhrase, failurePhrase } from "../../../tools/tool-result/result-phrase.js";

/** Count result rows from CLI adapter array / fanout sections / success envelopes. */
export function countWebSearchHits(rawOutput: string): number | null {
  const trimmed = rawOutput.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(leadingJsonText(trimmed)) as {
        success?: unknown;
        results?: unknown;
      };
      if (parsed.success === false) return null;
      if (Array.isArray(parsed.results)) return parsed.results.length;
    } catch (error) {
      noteSuppressedError("web-search-result.countWebSearchHits", error, "probe");
      return null;
    }
  }
  if (trimmed.startsWith("[")) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      return Array.isArray(parsed) ? parsed.length : null;
    } catch (error) {
      noteSuppressedError("web-search-result.countWebSearchHits-2", error, "probe");
      return null;
    }
  }
  // Fanout: === Results for query N ===\n[...rows...]
  if (trimmed.includes("=== Results for query")) {
    let hits = 0;
    let foundSection = false;
    for (const section of trimmed.split(/^=== Results for query \d+:.*===$/m)) {
      const body = section.trim();
      if (!body) continue;
      foundSection = true;
      if (/^error:/i.test(body)) continue;
      if (body.startsWith("[")) {
        try {
          const rows: unknown = JSON.parse(body);
          if (Array.isArray(rows)) hits += rows.length;
          continue;
        } catch (error) {
          noteSuppressedError("web-search-result.countWebSearchHits#1", error, "probe");
        }
      }
      if (body.startsWith("{")) {
        try {
          const parsed = JSON.parse(body) as { success?: unknown; results?: unknown };
          if (parsed.success === false) continue;
          if (Array.isArray(parsed.results)) hits += parsed.results.length;
          continue;
        } catch (error) {
          noteSuppressedError("web-search-result.countWebSearchHits#2", error, "probe");
        }
      }
      hits += 1;
    }
    return foundSection ? hits : null;
  }
  return null;
}

export function formatWebSearchResult(rawOutput: string): DisplayPhrase | null {
  const trimmed = rawOutput.trim();
  if (trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(leadingJsonText(trimmed)) as Record<string, unknown>;
      if (parsed.success === false) {
        return failurePhrase(parsed.error, "result.default_search_failed");
      }
      if (parsed.success === true) {
        return textPhrase(formatToon(parsed));
      }
    } catch (error) {
      noteSuppressedError("web-search-result.formatWebSearchResult", error, "probe");
      return null;
    }
  }
  const hits = countWebSearchHits(rawOutput);
  if (hits === null) return null;
  return chromePhrase("success", phrase("result.web_search_results", { count: hits }));
}
