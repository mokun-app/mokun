/**
 * The parse half of structured tool execution results (`ok` / `kind` /
 * `result`), with no presentation dependency: the outcome classifier reads it
 * and sits below the envelope's phrase builders in the import graph.
 */

import { leadingJsonText } from "../../utils/json-in-text.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

export type ToolResultKind = "listing" | "file" | "not_found" | "error" | "text" | "empty";

export interface ToolResultEnvelope {
  ok: boolean;
  kind: ToolResultKind;
  path?: string;
  result: unknown;
}

export const ENVELOPE_MARKER = '"ok":';

export function parseToolResultEnvelope(raw: string): ToolResultEnvelope | null {
  const trimmed = raw.trimStart();
  if (!trimmed.startsWith("{") || !trimmed.includes(ENVELOPE_MARKER)) return null;
  try {
    const parsed = JSON.parse(leadingJsonText(trimmed)) as Record<string, unknown>;
    if (typeof parsed.ok !== "boolean" || typeof parsed.kind !== "string") return null;
    return {
      ok: parsed.ok,
      kind: parsed.kind as ToolResultKind,
      ...(typeof parsed.path === "string" ? { path: parsed.path } : {}),
      result: parsed.result
    };
  } catch (error) {
    noteSuppressedError("tool-result-envelope-parse.parseToolResultEnvelope", error, "probe");
    return null;
  }
}
