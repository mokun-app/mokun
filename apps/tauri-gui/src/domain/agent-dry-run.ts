/**
 * The dry-run, grant-suggestion and trigger-preview parts of the agent routes
 * (`packages/runtime/src/agent/agent-runs/agents-wire.ts`), decoded tolerantly: a
 * malformed entry is dropped, never the list. The runtime words triggers and
 * validates them; the client only displays what it is told.
 */

import { readToolHint, type McpToolHint } from "./agent-grant-sections.js";
import { isRecord } from "./is-record.js";

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value : undefined;
}

/** One call a dry run did not run: a simulated built-in write, or an MCP call the person skipped. */
export interface WouldDoView {
  tool: string;
  label: string;
  /** The built-in effect class; absent for an MCP tool. */
  access?: "write" | "delete";
  rule: string;
  argsSummary: string;
}

export function readWouldDo(value: unknown): WouldDoView[] {
  return (Array.isArray(value) ? value : []).flatMap((entry) => {
    const tool = isRecord(entry) ? text(entry.tool) : undefined;
    const rule = isRecord(entry) ? text(entry.rule) : undefined;
    if (!isRecord(entry) || !tool || !rule) return [];
    const access = entry.access === "write" || entry.access === "delete" ? entry.access : undefined;
    return [
      {
        tool,
        label: text(entry.label) ?? tool,
        ...(access ? { access } : {}),
        rule,
        argsSummary: typeof entry.argsSummary === "string" ? entry.argsSummary : ""
      }
    ];
  });
}

/** The question of a dry run about one MCP tool: run it for real, or skip it. */
export interface DryRunAskView {
  /** What the server says about the tool, when it said anything. */
  hint?: McpToolHint;
  /** The first call's arguments, short; absent for a companion client and in the chat's own ask. */
  argsSummary?: string;
}

/** The `dryRun` of a pending permission or a waiting entry; undefined when the ask is no dry-run question. */
export function readDryRunAsk(value: unknown): DryRunAskView | undefined {
  if (!isRecord(value)) return undefined;
  const hint = readToolHint(value.hint);
  const argsSummary = text(value.argsSummary);
  return { ...(hint ? { hint } : {}), ...(argsSummary ? { argsSummary } : {}) };
}

/** A broader read rule offered after repeated one-off allowed reads. */
export interface GrantSuggestionView {
  rule: string;
  /** `domains` or `folder`. */
  basis: string;
  count: number;
  examples: string[];
}

export function readGrantSuggestions(value: unknown): GrantSuggestionView[] {
  return (Array.isArray(value) ? value : []).flatMap((entry) => {
    const rule = isRecord(entry) ? text(entry.rule) : undefined;
    if (!isRecord(entry) || !rule) return [];
    return [
      {
        rule,
        basis: text(entry.basis) ?? "folder",
        count: typeof entry.count === "number" ? Math.max(0, Math.floor(entry.count)) : 0,
        examples: (Array.isArray(entry.examples) ? entry.examples : []).filter(
          (example): example is string => typeof example === "string"
        )
      }
    ];
  });
}

/** The one-line `summary` of each trigger entry, in order (empty text when an entry has none). */
export function readTriggerSummaries(value: unknown): string[] {
  return (Array.isArray(value) ? value : []).map((entry) =>
    isRecord(entry) && typeof entry.summary === "string" ? entry.summary : ""
  );
}

/** A `previewAgentTrigger` result. */
export interface TriggerPreviewView {
  valid: boolean;
  error?: string;
  summary: string;
  /** ISO times of the next runs (a schedule only). */
  next: string[];
}

/** A `previewAgentTrigger` result; null for a failed call. */
export function readTriggerPreview(result: unknown): TriggerPreviewView | null {
  if (!isRecord(result) || result.success !== true) return null;
  const error = text(result.error);
  return {
    valid: result.valid === true,
    ...(error ? { error } : {}),
    summary: typeof result.summary === "string" ? result.summary : "",
    next: (Array.isArray(result.next) ? result.next : []).filter(
      (iso): iso is string => typeof iso === "string"
    )
  };
}
