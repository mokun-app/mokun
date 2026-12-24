/**
 * Structured tool **execution** results (`ok` / `kind` / `result`).
 *
 * Distinct from structured-tool-mode's model-output `mokun_tool_envelope` grammar
 * and StreamAccumulator JSON repair — those handle what the model emits; this
 * wraps what tools return so listings and errors classify reliably.
 */

import { asScalarString } from "../../utils/unknown-record.js";
import { chromePhrase, failurePhrase } from "../../agent/formatters/result-phrase.js";
import { phrase, textPhrase } from "../../agent/presentation/display-catalog/render-phrase.js";
import type { DisplayPhrase } from "../../contracts/presentation-types.js";
import {
  parseToolResultEnvelope,
  type ToolResultEnvelope,
  type ToolResultKind
} from "./tool-result-envelope-parse.js";

export { parseToolResultEnvelope, type ToolResultEnvelope, type ToolResultKind };

export interface ListingEntry {
  name: string;
  path: string;
  /** Present only when the caller asked for details (workspace_ls/glob `details`). */
  type?: "file" | "dir";
  kind?: string;
  size?: number;
  modified?: string;
}

export interface ListingPayload {
  entries: ListingEntry[];
  totalEntries: number;
  truncated: boolean;
  /** Offset of the next page when truncated (details listings). */
  nextOffset?: number;
  /** One line on what to do next (e.g. the listed path is a file). */
  note?: string;
}

export function formatToolResultEnvelope(envelope: ToolResultEnvelope): string {
  return JSON.stringify(envelope);
}

export function formatListingEnvelope(
  dirPath: string,
  entryNames: string[],
  options?: { totalEntries?: number; truncated?: boolean }
): string {
  const entries: ListingEntry[] = entryNames.map((name) => ({
    name,
    path: dirPath === "." || dirPath === "" ? name : `${dirPath.replace(/\/$/, "")}/${name}`
  }));
  return formatToolResultEnvelope({
    ok: true,
    kind: "listing",
    path: dirPath,
    result: {
      entries,
      totalEntries: options?.totalEntries ?? entryNames.length,
      truncated: options?.truncated ?? false
    } satisfies ListingPayload
  });
}

/** Listing whose entries already carry metadata (workspace-listing.ts). */
export function formatDetailedListingEnvelope(
  dirPath: string,
  entries: ListingEntry[],
  options: { totalEntries: number; truncated: boolean; nextOffset?: number; note?: string }
): string {
  return formatToolResultEnvelope({
    ok: true,
    kind: "listing",
    path: dirPath,
    result: {
      entries,
      totalEntries: options.totalEntries,
      truncated: options.truncated,
      ...(options.nextOffset !== undefined ? { nextOffset: options.nextOffset } : {}),
      ...(options.note ? { note: options.note } : {})
    } satisfies ListingPayload
  });
}

export function formatErrorEnvelope(
  kind: "error" | "not_found",
  path: string | undefined,
  message: string
): string {
  return formatToolResultEnvelope({
    ok: false,
    kind,
    ...(path ? { path } : {}),
    result: { message }
  });
}

export function listingPayloadFromEnvelope(
  envelope: ToolResultEnvelope
): ListingPayload | undefined {
  if (envelope.kind !== "listing" || !envelope.ok) return undefined;
  const result = envelope.result;
  if (!result || typeof result !== "object") return undefined;
  const payload = result as Record<string, unknown>;
  if (!Array.isArray(payload.entries)) return undefined;
  const entries: ListingEntry[] = [];
  for (const item of payload.entries) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    if (typeof row.name === "string" && typeof row.path === "string") {
      entries.push({ name: row.name, path: row.path });
    }
  }
  return {
    entries,
    totalEntries: typeof payload.totalEntries === "number" ? payload.totalEntries : entries.length,
    truncated: payload.truncated === true
  };
}

/** The `message` of an object result, as text; undefined when it names none. */
function resultMessage(envelope: ToolResultEnvelope): string | undefined {
  const message =
    envelope.result && typeof envelope.result === "object"
      ? (envelope.result as Record<string, unknown>).message
      : undefined;
  return message === undefined || message === null ? undefined : asScalarString(message);
}

/** Human-readable one-liner for UI / formatToolResult, as catalog phrases. */
export function summarizeToolResultEnvelope(envelope: ToolResultEnvelope): DisplayPhrase {
  if (envelope.kind === "listing" && envelope.ok) {
    const listing = listingPayloadFromEnvelope(envelope);
    return phrase("result.listed_entries", {
      path: envelope.path ?? phrase("result.default_directory"),
      count: listing?.entries.length ?? 0
    });
  }
  if (envelope.kind === "file" && envelope.ok) {
    const path = envelope.path ?? phrase("result.default_file");
    const result = envelope.result;
    if (result && typeof result === "object") {
      const payload = result as Record<string, unknown>;
      if (typeof payload.strategy === "string" && typeof payload.content === "string") {
        return phrase("result.reduced", {
          path,
          strategy: payload.strategy,
          chars: asScalarString(payload.reducedChars ?? payload.content).length
        });
      }
    }
    return phrase("result.read_path", { path });
  }
  if (envelope.kind === "not_found") {
    const message = resultMessage(envelope);
    return chromePhrase(
      "failure",
      phrase("result.not_found", {
        path: envelope.path ? ` ${envelope.path}` : "",
        message: message === undefined ? phrase("result.default_not_found") : message.trimEnd()
      })
    );
  }
  if (!envelope.ok) return failurePhrase(resultMessage(envelope), "result.default_failed");
  return textPhrase(
    typeof envelope.result === "string" ? envelope.result : JSON.stringify(envelope.result)
  );
}
