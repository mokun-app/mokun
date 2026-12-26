/**
 * Fidelity that follows from a call's arguments alone: the caps on how much one
 * web_fetch, web_search or workspace_read runs.
 */

import { asScalarString } from "../../utils/unknown-record.js";
import { asStringArray, coerceUrlArray } from "../../utils/tool-arg-utils.js";
import {
  WEB_DOMAIN_LIST_MAX,
  WEB_FANOUT_MAX_QUERIES,
  WEB_FANOUT_MAX_URLS
} from "../../tools/web/web-tool-handlers-types.js";
import { WORKSPACE_READ_MAX_PATHS } from "../../tools/workspace-read/result-cap.js";
import { report } from "./fidelity-report.js";
import type { FidelityReport } from "./types.js";

/** web_fetch in its page-reading mode (collect / scrape delegate elsewhere). */
function webFetchReadsPages(args: Record<string, unknown>): boolean {
  const mode = asScalarString(args.mode ?? args.action, "fetch")
    .trim()
    .toLowerCase();
  return mode === "" || mode === "fetch";
}

/** What one web_fetch read of the pages it named: at most WEB_FANOUT_MAX_URLS. */
function measureWebFetchFidelity(
  args: Record<string, unknown>,
  normalizations: string[]
): FidelityReport | undefined {
  if (!webFetchReadsPages(args)) return undefined;
  const requested = new Set([
    ...coerceUrlArray(args.urls, Number.MAX_SAFE_INTEGER),
    ...coerceUrlArray(args.url, Number.MAX_SAFE_INTEGER)
  ]).size;
  const delivered = Math.min(requested, WEB_FANOUT_MAX_URLS);
  return report(
    { urls: requested },
    { urls: delivered },
    delivered < requested
      ? [
          {
            what: `${requested - delivered} url(s)`,
            why: `one web_fetch reads at most ${WEB_FANOUT_MAX_URLS} URLs; the first ${WEB_FANOUT_MAX_URLS} were read`,
            remedy: "fetch the remaining URLs in another call"
          }
        ]
      : [],
    normalizations
  );
}

/** What one workspace_read opened of the files it named: at most WORKSPACE_READ_MAX_PATHS. */
function measureWorkspaceReadFidelity(
  args: Record<string, unknown>,
  normalizations: string[]
): FidelityReport | undefined {
  const paths = asStringArray(args.paths, Number.MAX_SAFE_INTEGER).length;
  if (paths <= WORKSPACE_READ_MAX_PATHS) return undefined;
  return report(
    { paths },
    { paths: WORKSPACE_READ_MAX_PATHS },
    [
      {
        what: `${paths - WORKSPACE_READ_MAX_PATHS} of ${paths} paths`,
        why: `one workspace_read opens at most ${WORKSPACE_READ_MAX_PATHS} files; the first ${WORKSPACE_READ_MAX_PATHS} were read`,
        remedy: "read the remaining files in another call"
      }
    ],
    normalizations
  );
}

/** Tools whose fidelity follows from their arguments alone (a cap on what one call runs). */
export const ARGUMENT_FIDELITY: Readonly<
  Record<
    string,
    (args: Record<string, unknown>, normalizations: string[]) => FidelityReport | undefined
  >
> = {
  web_fetch: measureWebFetchFidelity,
  web_search: measureWebSearchFidelity,
  workspace_read: measureWorkspaceReadFidelity
};

/** What one web_search call ran of what it named: queries and filter domains are capped. */
function measureWebSearchFidelity(
  args: Record<string, unknown>,
  normalizations: string[]
): FidelityReport | undefined {
  const requested: Record<string, number> = {};
  const delivered: Record<string, number> = {};
  const dropped: FidelityReport["dropped"] = [];
  const capped = (unit: string, count: number, cap: number, remedy: string, why: string): void => {
    if (count <= cap) return;
    requested[unit] = count;
    delivered[unit] = cap;
    dropped.push({ what: `${count - cap} of ${count} ${unit}`, why, remedy });
  };
  const queries = new Set([
    ...asStringArray(args.query, 1),
    ...asStringArray(args.queries, Number.MAX_SAFE_INTEGER)
  ]).size;
  capped(
    "queries",
    queries,
    WEB_FANOUT_MAX_QUERIES,
    "send the remaining queries in a second web_search call",
    `one web_search runs at most ${WEB_FANOUT_MAX_QUERIES} queries; the first ${WEB_FANOUT_MAX_QUERIES} ran, the rest were not run`
  );
  for (const key of ["allowed_domains", "blocked_domains"]) {
    capped(
      key,
      asStringArray(args[key], Number.MAX_SAFE_INTEGER).length,
      WEB_DOMAIN_LIST_MAX,
      "repeat the call with the remaining domains if they matter",
      `at most ${WEB_DOMAIN_LIST_MAX} domains are applied per filter; the first ${WEB_DOMAIN_LIST_MAX} were used`
    );
  }
  return report(requested, delivered, dropped, normalizations);
}
