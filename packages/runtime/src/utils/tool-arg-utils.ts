export function asStringArray(value: unknown, max: number): string[] {
  // Local models pass bare strings or JSON-stringified arrays where schemas
  // want string[]. Mirror coerceUrlArray so handlers stay tolerant when the
  // airlock is off/observe — enforce path already wraps in the wire plane.
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return [];
    if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
      try {
        return asStringArray(JSON.parse(trimmed), max);
      } catch {
        return [trimmed].slice(0, max);
      }
    }
    return [trimmed].slice(0, max);
  }
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
    .map((item) => item.trim())
    .slice(0, max);
}

export function coerceUrlArray(value: unknown, max: number): string[] {
  if (Array.isArray(value)) return asStringArray(value, max);
  if (typeof value !== "string") return [];

  const trimmed = value.trim();
  if (!trimmed) return [];

  if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
    try {
      return coerceUrlArray(JSON.parse(trimmed), max);
    } catch {
      const urls = trimmed.match(/https?:\/\/[^\s"'[\],]+/gi) ?? [];
      return Array.from(new Set(urls.map((url) => url.trim()))).slice(0, max);
    }
  }

  return [trimmed].slice(0, max);
}

/** First non-empty string among arg aliases (local models mix `path` / `file`). */
export function pickStringArg(args: Record<string, unknown>, keys: string[]): string | undefined {
  for (const key of keys) {
    const value = args[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return undefined;
}

/** Alias keys local/cloud models invent for workspace_replace old/new text. */
export const REPLACE_OLD_TEXT_KEYS = [
  "old_string",
  "oldText",
  "old_text",
  "old",
  "search",
  "from"
] as const;
export const REPLACE_NEW_TEXT_KEYS = [
  "new_string",
  "newText",
  "new_text",
  "new",
  "replace",
  "to"
] as const;

/** Local models often JSON-stringify arrays/objects in tool args. */
export function coerceJsonArray(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  if (typeof value !== "string") return [];
  const trimmed = value.trim();
  if (!trimmed.startsWith("[")) return [];
  try {
    const parsed: unknown = JSON.parse(trimmed);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function coerceJsonObject(value: unknown): Record<string, unknown> | null {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed.startsWith("{")) return null;
  try {
    const parsed: unknown = JSON.parse(trimmed);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/** Accept true / "true" / false / "false"; undefined when unset. */
export function coerceOptionalBoolean(value: unknown): boolean | undefined {
  if (value === true) return true;
  if (value === false) return false;
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (normalized === "true") return true;
    if (normalized === "false") return false;
  }
  return undefined;
}

/**
 * Local/cloud models often pass file `content` as an object/array (especially
 * for JSON configs) or as a non-string scalar. Schema requires string — coerce
 * without inventing empty files for null/undefined.
 */
export function coerceFileContentArg(value: unknown): {
  content: string | undefined;
  normalization?: string;
} {
  if (typeof value === "string") return { content: value };
  if (value === null || value === undefined) return { content: undefined };
  if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") {
    return { content: String(value), normalization: "content_scalar_to_string" };
  }
  if (typeof value === "object") {
    try {
      return {
        content: `${JSON.stringify(value, null, 2)}\n`,
        normalization: "content_object_to_json_string"
      };
    } catch {
      return { content: undefined };
    }
  }
  return { content: undefined };
}

/** A slot filled with a language's spelling of "no value" (`"None"`, `"null"`) is as empty as `""`. */
const NULL_SPELLINGS: ReadonlySet<string> = new Set(["None", "null", "nil", "undefined"]);

/** A string that only spells "no value" — a grammar slot the model filled with nothing. */
export function isNullSpelling(value: unknown): boolean {
  return typeof value === "string" && NULL_SPELLINGS.has(value.trim());
}
