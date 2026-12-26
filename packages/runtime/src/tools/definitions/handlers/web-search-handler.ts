import type { SearchCallOptions } from "../../web/web-search.js";
import { parseSearchSourceKind, resolveSearchPage } from "../../web/web-search-filters.js";
import { asStringArray } from "../../../utils/tool-arg-utils.js";
import {
  extractSearchResultUrls,
  PREFETCH_BATCH_TOTAL_MAX,
  schedulePrefetch
} from "./web-prefetch-cache.js";
import {
  WEB_DOMAIN_LIST_MAX,
  WEB_FANOUT_MAX_QUERIES,
  type WebToolHandlerDeps
} from "../../web/web-tool-handlers-types.js";
import { missingTargetError } from "../../tool-arg-targets.js";
import { noteSuppressedError, unknownErrorMessage } from "../../../utils/unknown-error.js";
import { isRecord } from "../../../utils/unknown-record.js";

/** Shared by web_search and deep_research so source filters stay one plane. */
export function searchCallOptionsFromArgs(args: Record<string, unknown>): SearchCallOptions {
  const searchOptions: SearchCallOptions = {};
  const allowed = asStringArray(args.allowed_domains, WEB_DOMAIN_LIST_MAX);
  const blocked = asStringArray(args.blocked_domains, WEB_DOMAIN_LIST_MAX);
  if (allowed.length > 0) searchOptions.allowedDomains = allowed;
  if (blocked.length > 0) searchOptions.blockedDomains = blocked;
  const maxResultsRaw = Number(args.max_results ?? args.maxResults);
  if (Number.isFinite(maxResultsRaw)) {
    searchOptions.maxResults = Math.max(1, Math.min(20, Math.floor(maxResultsRaw)));
  }
  const pageRaw = Number(args.page);
  if (Number.isFinite(pageRaw)) {
    searchOptions.page = resolveSearchPage(pageRaw);
  }
  if (
    args.recency === "day" ||
    args.recency === "week" ||
    args.recency === "month" ||
    args.recency === "year"
  ) {
    searchOptions.recency = args.recency;
  }
  const sourceKind = parseSearchSourceKind(args.source_kind ?? args.sourceKind);
  if (sourceKind) searchOptions.sourceKind = sourceKind;
  const similarTo =
    typeof args.similar_to === "string"
      ? args.similar_to.trim()
      : typeof args.similarTo === "string"
        ? args.similarTo.trim()
        : "";
  if (similarTo) searchOptions.similarTo = similarTo.slice(0, 2_048);
  return searchOptions;
}

/**
 * The JSON rows without `source`: provenance for the host (cache, web), the
 * same word on every hit and no help in choosing a page. Other shapes (TOON
 * tables, error lines) pass through.
 */
function withoutProvenanceKey(output: string): string {
  if (!output.startsWith("[")) return output;
  try {
    const rows: unknown = JSON.parse(output);
    if (!Array.isArray(rows)) return output;
    return JSON.stringify(
      (rows as unknown[]).map((row): unknown => {
        if (!isRecord(row)) return row;
        const { source: _source, ...rest } = row;
        return rest;
      })
    );
  } catch (error) {
    noteSuppressedError("web-search-handler.withoutProvenanceKey", error, "probe");
    return output;
  }
}

export async function handleWebSearch(
  workspaceRoot: string,
  args: Record<string, unknown>,
  deps: WebToolHandlerDeps
): Promise<string> {
  // A call naming both keys is folded by the airlock; without it, both still run.
  const queries = [
    ...new Set([
      ...asStringArray(args.query, 1),
      ...asStringArray(args.queries, WEB_FANOUT_MAX_QUERIES)
    ])
  ].slice(0, WEB_FANOUT_MAX_QUERIES);
  if (queries.length === 0) {
    return JSON.stringify({
      success: false,
      error: `${missingTargetError("web_search")}.`
    });
  }

  const searchOptions = searchCallOptionsFromArgs(args);
  // The model declares picture searches (`type: "images"`) — the same in every language.
  const isImageSearch = args.type === "images" || args.kind === "images";
  if (isImageSearch) searchOptions.kind = "images";

  const run = async (query: string): Promise<{ output: string; note?: string }> => {
    let note: string | undefined;
    const output = withoutProvenanceKey(
      await deps.webSearch.search(query, {
        ...searchOptions,
        onFilterNote: (line) => {
          note = line;
        }
      })
    );
    return note ? { output, note } : { output };
  };
  const heading = (index: number, query: string, note?: string): string =>
    `=== Results for query ${index + 1}: "${query}"${note ? ` (${note})` : ""} ===`;

  if (queries.length === 1) {
    const { output, note } = await run(queries[0]!);
    // Image results are image binaries — nothing useful to prefetch as pages.
    if (!isImageSearch) {
      schedulePrefetch(workspaceRoot, extractSearchResultUrls(output), deps.webSearch.fetchUrl);
    }
    // A relaxed filter is announced in the section heading, the one line every
    // result reader (citations, row counts, the detail list) already skips.
    return note ? `${heading(0, queries[0]!, note)}\n${output}` : output;
  }

  const settled = await Promise.all(
    queries.map(async (query) => {
      try {
        return await run(query);
      } catch (err) {
        return { output: `Error: ${unknownErrorMessage(err, "search failed")}` };
      }
    })
  );
  if (!isImageSearch) {
    const prefetchUrls = Array.from(
      new Set(settled.flatMap((result) => extractSearchResultUrls(result.output)))
    );
    schedulePrefetch(
      workspaceRoot,
      prefetchUrls,
      deps.webSearch.fetchUrl,
      PREFETCH_BATCH_TOTAL_MAX
    );
  }
  return settled
    .map((result, index) => `${heading(index, queries[index]!, result.note)}\n${result.output}`)
    .join("\n\n");
}
