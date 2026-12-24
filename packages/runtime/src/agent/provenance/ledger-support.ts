/**
 * Pure helpers of the untrusted-content ledger: path and URL shaping, bounded
 * ordered sets, and the origin a stored result remembers.
 */

import { normalizeWorkspaceRelPath } from "../../tools/workspace/workspace-scan-utils.js";
import { extractEgressUrls } from "./egress-destination-policy.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { trimTrailing } from "../../utils/char-trim.js";

/** Where a stored untrusted result came from: the tool that returned it and the one page it fetched, when the call named exactly one. */
export interface ResultOrigin {
  tool: string;
  url?: string;
}

/** The page a call fetched, without query or fragment; undefined unless the call named exactly one page. */
export function singlePageOf(
  toolName: string,
  argumentsJson: string,
  workspaceRoot?: string
): string | undefined {
  const pages = new Set<string>();
  for (const url of extractEgressUrls(toolName, argumentsJson, workspaceRoot)) {
    const parsed = parsedUrl(url);
    if (parsed && /^https?:$/.test(parsed.protocol))
      pages.add(`${parsed.origin}${parsed.pathname}`);
  }
  return pages.size === 1 ? [...pages][0] : undefined;
}

/** `path` relative to the workspace root, without a trailing slash. */
export function rootRelativePath(path: string, workspaceRoot: string | undefined): string {
  const normalized = trimTrailing(normalizeWorkspaceRelPath(path), "/");
  const root = workspaceRoot ? trimTrailing(normalizeWorkspaceRelPath(workspaceRoot), "/") : "";
  if (!root) return normalized;
  if (normalized === root) return "";
  return normalized.startsWith(`${root}/`) ? normalized.slice(root.length + 1) : normalized;
}

export function appendBounded(
  order: string[],
  seen: Set<string>,
  values: readonly string[],
  maxSize: number
): void {
  for (const value of values) {
    if (!value || seen.has(value)) continue;
    seen.add(value);
    order.push(value);
    while (order.length > maxSize) {
      const dropped = order.shift();
      if (dropped) seen.delete(dropped);
    }
  }
}

export function parsedUrl(url: string): URL | undefined {
  try {
    return new URL(url);
  } catch (error) {
    noteSuppressedError("untrusted-content-ledger.parsedUrl", error, "probe");
    return undefined;
  }
}

/** What a yes to a write question would allow: the origins of the results it names, and how many offered sources have none. */
export interface OfferedSources {
  origins: ResultOrigin[];
  unattributed: number;
}

/**
 * Open questions (egress or write) kept at once: one per call in flight.
 * @provenance cap
 */
export const MAX_OFFERED_CALLS = 16;
