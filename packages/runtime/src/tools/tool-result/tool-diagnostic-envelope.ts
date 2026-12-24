import { pathKindHasSymbols } from "../workspace-write/edit-guidance.js";
import { chromePhrase } from "../../agent/formatters/result-phrase.js";
import { phrase } from "../../agent/presentation/display-catalog/render-phrase.js";
import type { DisplayPhrase } from "../../contracts/presentation-types.js";
import type { ToolResultChromeKind } from "./tool-result-outcome.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

export type ToolDiagnosticClass =
  | "match_miss"
  | "ambiguous_match"
  | "policy_block"
  | "post_write_diagnostics"
  | "background_task"
  | "noop_replace"
  | "overlapping_write"
  | "claimed_files_missing"
  | "subagent_batch_complete";

export type ToolDiagnosticSeverity = "info" | "warning" | "error";

export type ToolDiagnosticNextAction =
  | "paste_suggested_old_string"
  | "targeted_workspace_read"
  | "use_anchored_range_edit"
  | "use_workspace_replace_symbol"
  | "set_replace_all"
  | "use_workspace_search"
  | "fix_post_write_errors"
  | "inspect_background_task"
  | "change_replacement_values"
  | "check_plan_progress"
  | "respawn_for_missing_files";

export interface ToolDiagnosticEnvelope {
  kind: "diagnostic";
  class: ToolDiagnosticClass;
  severity: ToolDiagnosticSeverity;
  message: string;
  nextAction: ToolDiagnosticNextAction;
  evidence?: Record<string, unknown>;
  alternateActions?: string[];
  doNotRepeat?: boolean;
}

const DIAGNOSTIC_MARKER = '"kind":"diagnostic"';

export function formatToolDiagnosticEnvelope(envelope: ToolDiagnosticEnvelope): string {
  return JSON.stringify(envelope);
}

export function parseToolDiagnosticEnvelope(raw: string): ToolDiagnosticEnvelope | null {
  const trimmed = raw.trim();
  const embedded = trimmed.match(/\{.*"kind":"diagnostic".*\}/s)?.[0];
  if (!embedded || !embedded.includes(DIAGNOSTIC_MARKER)) return null;
  try {
    const parsed = JSON.parse(embedded) as Record<string, unknown>;
    if (parsed.kind !== "diagnostic") return null;
    if (
      typeof parsed.class !== "string" ||
      typeof parsed.severity !== "string" ||
      typeof parsed.message !== "string" ||
      typeof parsed.nextAction !== "string"
    ) {
      return null;
    }
    return {
      kind: "diagnostic",
      class: parsed.class as ToolDiagnosticClass,
      severity: parsed.severity as ToolDiagnosticSeverity,
      message: parsed.message,
      nextAction: parsed.nextAction as ToolDiagnosticNextAction,
      ...(parsed.evidence && typeof parsed.evidence === "object"
        ? { evidence: parsed.evidence as Record<string, unknown> }
        : {}),
      ...(Array.isArray(parsed.alternateActions)
        ? {
            alternateActions: parsed.alternateActions.filter(
              (item): item is string => typeof item === "string"
            )
          }
        : {}),
      ...(parsed.doNotRepeat === true ? { doNotRepeat: true } : {})
    };
  } catch (error) {
    noteSuppressedError("tool-diagnostic-envelope.parseToolDiagnosticEnvelope", error, "probe");
    return null;
  }
}

const SEVERITY_CHROME: Record<ToolDiagnosticSeverity, ToolResultChromeKind> = {
  error: "failure",
  warning: "warning",
  info: "info"
};

export function summarizeToolDiagnosticEnvelope(envelope: ToolDiagnosticEnvelope): DisplayPhrase {
  const alternatives =
    envelope.alternateActions && envelope.alternateActions.length > 0
      ? phrase("result.diagnostic_alternatives", { list: envelope.alternateActions.join("; ") })
      : "";
  return chromePhrase(
    SEVERITY_CHROME[envelope.severity] ?? "info",
    phrase("result.diagnostic", {
      message: envelope.message,
      next: envelope.nextAction,
      alternatives
    })
  );
}

/**
 * A needle this long is a retyped block: one drifted byte breaks the whole
 * match, so the miss points at an anchored range edit instead of another paste.
 * @provenance design
 */
const LARGE_REPLACE_NEEDLE_LINES = 40;

/** Line count of the failed `old_string`; undefined when the caller has none. */
export function isLargeReplaceNeedle(oldString: string | undefined): boolean {
  return oldString !== undefined && oldString.split("\n").length >= LARGE_REPLACE_NEEDLE_LINES;
}

/** Tools the live request offers; undefined (no surface known) names none. */
export type OfferedTools = ReadonlySet<string> | undefined;

export function isOffered(offered: OfferedTools, tool: string): boolean {
  return offered?.has(tool) === true;
}

/** File-kind gate for replace diagnostics — same predicate as RecoveryMode builders. */
export function diagnosticNextActionForReplace(input: {
  kind: "match_miss" | "ambiguous_match";
  path: string;
  hasSuggestedOldString: boolean;
  largeNeedle?: boolean;
  offered?: OfferedTools;
}): ToolDiagnosticNextAction {
  if (input.kind === "ambiguous_match") return "set_replace_all";
  if (input.largeNeedle && isOffered(input.offered, "workspace_edit_anchored")) {
    return "use_anchored_range_edit";
  }
  if (input.hasSuggestedOldString) return "paste_suggested_old_string";
  return "targeted_workspace_read";
}

export function diagnosticAlternateActionsForReplace(input: {
  kind: "match_miss" | "ambiguous_match";
  path: string;
  largeNeedle?: boolean;
  offered?: OfferedTools;
}): string[] {
  if (input.kind === "ambiguous_match") {
    return ["set replace_all: true", "enlarge old_string until unique"];
  }
  if (input.largeNeedle) {
    return [
      isOffered(input.offered, "workspace_edit_anchored")
        ? "do not retype the block: workspace_edit_anchored with anchor (first line) + end_anchor (last line) replaces the range, or replace_block / delete_block with only the opening line as anchor"
        : "do not retype the block: replace it in smaller pieces, each old_string copied from a fresh targeted read"
    ];
  }
  const alternates: string[] = [];
  if (pathKindHasSymbols(input.path) && isOffered(input.offered, "workspace_replace_symbol")) {
    alternates.push("use workspace_replace_symbol for whole-function fixes");
  }
  if (alternates.length > 0) return alternates;
  return [
    "enlarge old_string until unique",
    ...(isOffered(input.offered, "workspace_create")
      ? ["rewrite a small file with ONE complete workspace_create"]
      : [])
  ];
}
