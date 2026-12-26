/**
 * The arguments of `workspace_replace_symbol` as the handler reads them; the
 * provenance check reads the same entries.
 */

import type { SymbolReplacement } from "../../symbols/index.js";
import { coerceJsonArray, pickStringArg } from "../../utils/tool-arg-utils.js";

/** An entry of replacements[] that could not be read as {path, symbol, text}. */
export interface InvalidSymbolReplacement {
  index: number;
  message: string;
}

/**
 * Models often pass a flat `{path, symbol, text}` instead of `replacements[]`,
 * or JSON-stringify the array. Normalize once here (airlock may also coerce).
 * Entries that cannot be read come back as `invalid` - they are reported next
 * to the ones that apply, never dropped.
 */
export function coerceSymbolReplacements(args: Record<string, unknown>): {
  replacements: SymbolReplacement[];
  invalid: InvalidSymbolReplacement[];
} {
  const hasReplacementsKey = args.replacements !== undefined && args.replacements !== null;
  const replacements: SymbolReplacement[] = [];
  const invalid: InvalidSymbolReplacement[] = [];
  coerceJsonArray(args.replacements).forEach((raw, index) => {
    const entry = normalizeSymbolReplacement(raw);
    if (entry) replacements.push(entry);
    else
      invalid.push({
        index,
        message: `replacements[${index}] needs path, symbol and text - it was not applied.`
      });
  });
  if (replacements.length > 0 || invalid.length > 0) return { replacements, invalid };
  // Explicit empty/malformed replacements[] — do not invent a flat call.
  if (hasReplacementsKey) return { replacements, invalid };

  const flat = normalizeSymbolReplacement(args);
  return { replacements: flat ? [flat] : [], invalid };
}

function normalizeSymbolReplacement(raw: unknown): SymbolReplacement | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const row = raw as Record<string, unknown>;
  const pathValue = pickStringArg(row, ["path", "file"]);
  const symbol = pickStringArg(row, ["symbol", "name"]);
  const text =
    pickStringArg(row, ["text", "new_text", "newText", "body", "content", "replacement"]) ??
    (typeof row.text === "string" ? row.text : undefined);
  if (!pathValue || !symbol || text === undefined) return null;
  const type = pickStringArg(row, ["type", "kind"]);
  return {
    path: pathValue,
    symbol,
    text,
    ...(type ? { type } : {})
  };
}
