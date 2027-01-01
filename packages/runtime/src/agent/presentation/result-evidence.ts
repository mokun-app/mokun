/**
 * Evidence extracted from completed tool output for the presentation plane.
 *
 * Args are intent; rawOutput is what actually happened. Prefer this module over
 * inventing counts/paths from arguments after a tool finishes.
 */

/** Resolved destination path from a JSON tool result (`path` / `outputPath` / …). */
/** Deliverable files a JSON tool result reports as written (sidecars, .mokun/ and skill intermediates excluded). */
import { leadingJsonText } from "../../utils/json-in-text.js";
import { isSkillIntermediateFile } from "../../skills/skill-output-paths.js";
import { resolveObservedWritePaths } from "../../tools/tool-effects.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { phrase } from "../../display-catalog/render-phrase.js";
import type { DisplayPhrase } from "../../contracts/presentation-types.js";
import { asRecord } from "../../utils/unknown-record.js";

export function extractWrittenFiles(
  rawOutput: string,
  intermediateFiles: readonly string[] = []
): string[] | undefined {
  const trimmed = rawOutput.trim();
  if (!trimmed.startsWith("{")) return undefined;
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(leadingJsonText(trimmed)) as Record<string, unknown>;
  } catch (error) {
    noteSuppressedError("result-evidence.extractWrittenFiles", error, "probe");
    return undefined;
  }
  if (parsed.success === false || !Array.isArray(parsed.writtenPaths)) return undefined;
  return userFacingWrites(parsed.writtenPaths, intermediateFiles);
}

/**
 * The files a successful call wrote, as the tool-effects registry observes them: the result's
 * `writtenPaths` for writers that report them, else the call's path arguments (`workspace_create`
 * answers in prose, so its result alone names no file).
 */
export function observedWrittenFiles(
  toolName: string,
  argumentsJson: string,
  rawOutput: string,
  intermediateFiles: readonly string[] = []
): string[] | undefined {
  return userFacingWrites(
    resolveObservedWritePaths({ toolName, argumentsJson, resultContent: rawOutput }),
    intermediateFiles
  );
}

/** Written paths without spec sidecars, `.mokun/` bookkeeping and a skill's working copies. */
function userFacingWrites(
  paths: readonly unknown[],
  intermediateFiles: readonly string[]
): string[] | undefined {
  const files = paths
    .filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0)
    .map((entry) => entry.trim())
    .filter(
      (entry) =>
        !entry.endsWith(".spec.json") &&
        !/(?:^|\/)\.mokun\//.test(entry) &&
        !isSkillIntermediateFile(entry, intermediateFiles)
    );
  return files.length ? [...new Set(files)] : undefined;
}

export function extractResultPath(rawOutput: string): string | undefined {
  const trimmed = rawOutput.trim();
  if (!trimmed.startsWith("{")) return undefined;
  try {
    const parsed = JSON.parse(leadingJsonText(trimmed)) as Record<string, unknown>;
    for (const key of ["path", "outputPath", "file", "filepath"] as const) {
      const value = parsed[key];
      if (typeof value === "string" && value.trim()) return value.trim();
    }
    const results = parsed.results;
    if (Array.isArray(results)) {
      for (const entry of results) {
        if (!entry || typeof entry !== "object") continue;
        const path = (entry as Record<string, unknown>).path;
        if (typeof path === "string" && path.trim()) return path.trim();
      }
    }
  } catch (error) {
    // not JSON
    noteSuppressedError("result-evidence.extractResultPath", error, "probe");
  }
  return undefined;
}

/** Widget rail detail from the normalized inlineWidget payload (capped/filtered). */
export function widgetDetailPhraseFromOutput(rawOutput: string): DisplayPhrase | undefined {
  const trimmed = rawOutput.trim();
  if (!trimmed.startsWith("{")) return undefined;
  try {
    const parsed = JSON.parse(leadingJsonText(trimmed)) as {
      inlineWidget?: { items?: unknown[]; rows?: unknown[] };
    };
    const widget = parsed.inlineWidget;
    if (!widget) return undefined;
    const itemCount = Array.isArray(widget.items) ? widget.items.length : 0;
    const rowCount = Array.isArray(widget.rows) ? widget.rows.length : 0;
    const count = itemCount || rowCount;
    if (count <= 0) return undefined;
    return phrase("summary.items", { count });
  } catch (error) {
    noteSuppressedError("result-evidence.widgetDetailPhraseFromOutput", error, "probe");
    return undefined;
  }
}

export const HARNESS_NOTE_LINE_RE = /^\[\S*\s[^\n]*\]$/;

/** First line of a failed text search (`(search error: …)` / `(error: …)`), else undefined. */
export function searchErrorLine(rawOutput: string): string | undefined {
  const text = rawOutput.trimStart();
  if (!text.startsWith("(search error:") && !text.startsWith("(error:")) return undefined;
  return text.split("\n")[0];
}

/**
 * Count ripgrep *match* lines (path:line:), not context lines (path-line-) or
 * definition-hint prose prepended by `withDefinitionHints`.
 */
export function countSearchMatchLines(rawOutput: string): number | undefined {
  // A whole-line bracketed sentence (`[No exact match — …]`) is harness
  // guidance appended to the result (stored sessions carry it), never a hit.
  const trimmed = rawOutput
    .split("\n")
    .filter((line) => !HARNESS_NOTE_LINE_RE.test(line.trim()))
    .join("\n")
    .trim();
  if (!trimmed || trimmed === "(no matches)") return 0;
  if (searchErrorLine(trimmed)) return undefined;

  let body = trimmed;
  const otherMatches = body.match(/\nOther matches:\n([\s\S]*)$/);
  if (otherMatches?.[1] !== undefined) {
    body = otherMatches[1];
  } else if (/^Defined in:/m.test(body) && !/^\S+:\d+:/m.test(body)) {
    // Hints-only response ("Defined in:" + "(no other matches)") — count hint hits.
    const hintHits = [...body.matchAll(/^\s+\S+:\d+\b/gm)].length;
    return hintHits > 0 ? hintHits : 0;
  }

  // Document hits (workspace_search over office/PDF content): one `file#ref  text`
  // line each under the "Document matches" header.
  let documentHits = 0;
  const documentHeaderAt = body.search(/^Document matches \(/m);
  if (documentHeaderAt >= 0) {
    documentHits = body
      .slice(documentHeaderAt)
      .split("\n")
      .slice(1)
      .filter((line) => /^\S.*#[^\s#]+ {2}/.test(line)).length;
    body = body.slice(0, documentHeaderAt).trim();
    if (!body || body === "(no matches)") return documentHits;
  }

  // Content mode matches: `file:line:text`. Context uses `file-line-text`.
  const matchLines = body.split("\n").filter((line) => /^\S+:\d+:/.test(line));
  if (matchLines.length > 0) return matchLines.length + documentHits;

  // files (-l) / glob: one path per line. count (-c): `file:N`.
  const paths = body.split("\n").filter((line) => {
    const t = line.trim();
    return (
      t.length > 0 && t !== "--" && !t.startsWith("Defined in:") && !t.startsWith("Other matches:")
    );
  });
  return paths.length + documentHits;
}

const DELIVERABLE_TOOL_RE = /^(?:create_\w+|update_artifact|patch_artifact|edit_document)$/;

/**
 * What a deliverable writer's result says beyond "saved": browser-checked,
 * QA passed or with findings, units not rendered, bound rows whose figures
 * are not in their cited source. Read from the structured result fields — a
 * saved file with open findings must not look the same as a checked one.
 */
export function deliverableCheckNotes(
  toolName: string,
  rawOutput: string
): DisplayPhrase[] | undefined {
  if (!DELIVERABLE_TOOL_RE.test(toolName)) return undefined;
  const trimmed = rawOutput.trim();
  if (!trimmed.startsWith("{")) return undefined;
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(leadingJsonText(trimmed)) as Record<string, unknown>;
  } catch (error) {
    noteSuppressedError("result-evidence.deliverableCheckNotes", error, "probe");
    return undefined;
  }
  if (parsed.success !== true) return undefined;
  const notes: DisplayPhrase[] = [];
  if (typeof parsed.verified === "string") notes.push(phrase("summary.browser_checked"));
  const checks = asRecord(parsed.quality)?.checks;
  if (Array.isArray(checks)) {
    const statuses = checks.map((check) => asRecord(check)?.status);
    const failed = statuses.filter((status) => status === "fail").length;
    const warned = statuses.filter((status) => status === "warn").length;
    if (failed > 0) notes.push(phrase("summary.qa_failed", { count: failed }));
    else if (warned > 0) notes.push(phrase("summary.qa_notes", { count: warned }));
    else if (notes.length === 0) notes.push(phrase("summary.qa_passed"));
  }
  if (parsed.status === "partial" && Array.isArray(parsed.dropped) && parsed.dropped.length > 0) {
    notes.push(phrase("summary.not_rendered", { count: parsed.dropped.length }));
  }
  const unbacked = (Array.isArray(parsed.dataSources) ? parsed.dataSources : []).reduce<number>(
    (sum, entry) => {
      const check = asRecord(asRecord(entry)?.rowSources);
      return sum + (check ? Number(check.checked ?? 0) - Number(check.backed ?? 0) : 0);
    },
    0
  );
  if (unbacked > 0) notes.push(phrase("summary.rows_not_found", { count: unbacked }));
  return notes.length > 0 ? notes : undefined;
}
