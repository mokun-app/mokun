/**
 * Definition-first search hints.
 *
 * A plain grep for a symbol buries the one line that matters — where it is
 * DEFINED — under every call site. Cursor closes that gap with an embedding
 * index; the AST symbol index already in this repo closes it deterministically,
 * with no similarity threshold to calibrate and no corpus to build.
 *
 * When a query looks like a single identifier, we ask the symbol index where it
 * is defined and put that above the grep output. Non-identifier queries (prose,
 * regexes, punctuation) are left alone — the hint is additive, never a filter.
 */

import path from "node:path";

import { getIndexedSymbols } from "../symbols/symbol-index.js";
import type { SymbolLocation } from "../symbols/types.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

/** Identifier shapes worth asking the symbol index about. */
const IDENTIFIER_RE = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

const MAX_HINTS = 8; // @provenance cap

export function isSymbolLikeQuery(query: string): boolean {
  const trimmed = query.trim();
  if (trimmed.length < 3 || trimmed.length > 80) return false;
  return IDENTIFIER_RE.test(trimmed);
}

/**
 * Render a "Defined in:" block for `query`, or "" when the query is not
 * identifier-shaped or the index knows no definition for it.
 *
 * Never throws: an uninitialized or partial index degrades to no hint, which
 * leaves the caller with exactly the grep output it had before.
 */
export function buildDefinitionHints(
  workspaceRoot: string,
  query: string,
  options?: { limit?: number }
): string {
  if (!isSymbolLikeQuery(query)) return "";

  let definitions: SymbolLocation[];
  try {
    definitions = getIndexedSymbols(
      workspaceRoot,
      query.trim(),
      "definition",
      options?.limit ?? MAX_HINTS
    );
  } catch (error) {
    noteSuppressedError("search-definition-hints.buildDefinitionHints", error, "probe");
    return "";
  }
  if (!definitions || definitions.length === 0) return "";

  const lines = definitions.map((location) => {
    const rel = path.isAbsolute(location.path)
      ? path.relative(workspaceRoot, location.path)
      : location.path;
    const kind = location.kind ? ` (${location.kind})` : "";
    return `  ${rel}:${location.startLine}${kind}`;
  });

  return [`Defined in:`, ...lines].join("\n");
}

/** Prepend definition hints to grep output, keeping both readable. */
export function withDefinitionHints(searchOutput: string, hints: string): string {
  if (!hints) return searchOutput;
  if (!searchOutput.trim() || searchOutput === "(no matches)") {
    return `${hints}\n\n(no other matches)`;
  }
  return `${hints}\n\nOther matches:\n${searchOutput}`;
}
