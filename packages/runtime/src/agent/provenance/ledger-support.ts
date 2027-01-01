/**
 * Pure helpers of the untrusted-content ledger: path and URL shaping, bounded
 * ordered sets, and the origin a stored result remembers.
 */

import { normalizeWorkspaceRelPath } from "../../workspace/workspace-scan-utils.js";
import { extractEgressUrls } from "./egress-destinations.js";
import { foreignTextIsGitHistory, type OutsideFiles } from "./result-origin.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { trimTrailing } from "../../utils/char-trim.js";

/** Where a stored untrusted result came from: the tool that returned it and the one page it fetched, when the call named exactly one. */
export interface ResultOrigin {
  tool: string;
  url?: string;
  /** The text is the project's own git history. */
  gitHistory?: true;
}

/** What the ledger keeps about the call behind an untrusted result. */
export function originOfResult(
  toolName: string,
  argumentsJson: string,
  content: string,
  workspaceRoot?: string,
  outside?: OutsideFiles
): ResultOrigin {
  const url = singlePageOf(toolName, argumentsJson, workspaceRoot);
  return {
    tool: toolName,
    ...(url ? { url } : {}),
    ...(foreignTextIsGitHistory(toolName, argumentsJson, content, workspaceRoot, outside)
      ? { gitHistory: true }
      : {})
  };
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
    noteSuppressedError("ledger-support.parsedUrl", error, "probe");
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

/**
 * A set that forgets its oldest half once it holds `capacity` values. Dropping
 * one value at a time from the front of a `Set` walks every value dropped
 * before it; two generations forget in one step.
 */
export class BoundedSet<T> {
  private older = new Set<T>();
  private newer = new Set<T>();

  constructor(private readonly capacity: number) {}

  add(value: T): void {
    if (this.newer.has(value)) return;
    this.newer.add(value);
    if (this.newer.size < this.capacity / 2) return;
    this.older = this.newer;
    this.newer = new Set<T>();
  }

  has(value: T): boolean {
    return this.newer.has(value) || this.older.has(value);
  }

  delete(value: T): void {
    this.newer.delete(value);
    this.older.delete(value);
  }

  get size(): number {
    return this.newer.size + this.older.size;
  }

  /** Oldest first. */
  values(): T[] {
    return [...this.older, ...this.newer];
  }
}
