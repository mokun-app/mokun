/**
 * donsetch web_search backend — keyless multi-engine consensus search with
 * local semantic reranking, run through the same bundled binary as the fetch
 * engine (process boundary, AGPL — see docs/License-Inventory.md).
 *
 * Real CLI contract (donsetch 3.4.4, verified against upstream source):
 *   donsetch search "query" --max-results N --json
 *   → stdout JSON: {results: [{title, url, snippet, score, consensus, engines}],
 *                   weak, cached, elapsed_ms, provider, engines: [...]}
 *   exit 0 on success; nonzero on permanent/transient/walled failure.
 */

import { execFile } from "node:child_process";
import { settleExecFailure } from "../../../platform/learned-exec.js";
import { opClass, startLearnedDeadline } from "../../../utils/learned-deadline.js";
import { forgetDonsetchBinary, resolveDonsetchBinary, donsetchEnv } from "./web-donsetch.js";
import type { SearchResult } from "../../web/web-search-types.js";
import { noteSuppressedError } from "../../../utils/unknown-error.js";
import { currentToolCallSignal } from "../../../utils/tool-call-context.js";

/**
 * Prior and floor of the learned `web-search:donsetch` deadline.
 * @provenance prior
 */
const DONSETCH_SEARCH_TIMEOUT_MS = 90_000;
/**
 * Safety cap: what a hung search may cost, however often it timed out before.
 * @provenance cap
 */
const DONSETCH_SEARCH_CEILING_MS = 180_000;
const DONSETCH_SEARCH_MAX_RESULTS = 12; // @provenance cap
const DONSETCH_SEARCH_MAX_OUTPUT_BYTES = 12 * 1024 * 1024; // @provenance cap

interface DonsetchSearchJson {
  results?: Array<{
    title?: unknown;
    url?: unknown;
    snippet?: unknown;
    score?: unknown;
    consensus?: unknown;
  }>;
  weak?: unknown;
  elapsed_ms?: unknown;
  provider?: unknown;
}

/**
 * Run one donsetch search. Returns null on any failure (binary missing,
 * nonzero exit, malformed JSON) so the WebSearch backend chain falls
 * through to the next backend — a donsetch regression can never take
 * web_search down.
 */
export async function runDonsetchSearch(
  query: string,
  maxResults: number
): Promise<SearchResult[] | null> {
  const binary = await resolveDonsetchBinary();
  if (!binary) return null;

  const clamped = Math.max(1, Math.min(DONSETCH_SEARCH_MAX_RESULTS, Math.floor(maxResults) || 7));
  const learned = startLearnedDeadline({
    key: opClass("web-search", "donsetch"),
    priorMs: DONSETCH_SEARCH_TIMEOUT_MS,
    ceilingMs: DONSETCH_SEARCH_CEILING_MS
  });
  const signal = currentToolCallSignal();
  return await new Promise<SearchResult[] | null>((resolve) => {
    execFile(
      binary,
      ["search", query, "--max-results", String(clamped), "--json"],
      {
        timeout: learned.deadline.ms,
        maxBuffer: DONSETCH_SEARCH_MAX_OUTPUT_BYTES,
        windowsHide: true,
        env: donsetchEnv(),
        ...(signal ? { signal } : {})
      },
      (err, stdout) => {
        if (err) {
          forgetDonsetchBinary(err);
          if (signal?.aborted) learned.settle("error");
          else settleExecFailure(learned, err);
          resolve(null);
          return;
        }
        learned.settle("ok");
        resolve(parseDonsetchSearch(stdout ?? ""));
      }
    );
  });
}

function parseDonsetchSearch(stdout: string): SearchResult[] | null {
  let parsed: DonsetchSearchJson;
  try {
    parsed = JSON.parse(stdout.trim()) as DonsetchSearchJson;
  } catch (error) {
    noteSuppressedError("web-donsetch-search.parseDonsetchSearch", error, "probe");
    return null;
  }
  if (!Array.isArray(parsed.results)) return null;
  const results: SearchResult[] = [];
  for (const row of parsed.results) {
    if (typeof row.url !== "string" || !row.url.trim()) continue;
    results.push({
      title: typeof row.title === "string" && row.title.trim() ? row.title : row.url,
      url: row.url,
      snippet: typeof row.snippet === "string" ? row.snippet : "",
      source: "web"
    });
  }
  return results;
}
