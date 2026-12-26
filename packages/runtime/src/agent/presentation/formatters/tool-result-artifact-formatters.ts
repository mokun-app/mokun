/** Summaries of artifact and inline-widget results for the GUI and history. */

import { noteSuppressedError } from "../../../utils/unknown-error.js";
import { phrase } from "../../../display-catalog/render-phrase.js";
import type { StepProseKey } from "../../../display-catalog/step-prose-en.js";
import type { DisplayPhrase } from "../../../contracts/presentation-types.js";
import { chromePhrase, failurePhrase } from "../../../tools/tool-result/result-phrase.js";

const ARTIFACT_RESULT_TOOLS: ReadonlySet<string> = new Set([
  "create_artifact",
  "update_artifact",
  "create_whiteboard_artifact",
  "validate_artifact"
]);

/** The rendered-widget line of `create_inline_widget`; null when the output is not its JSON. */
export function formatInlineWidgetResult(
  toolName: string,
  rawOutput: string
): DisplayPhrase | null {
  if (toolName !== "create_inline_widget" || !rawOutput.startsWith("{")) return null;
  try {
    const parsed = JSON.parse(rawOutput) as Record<string, unknown>;
    const widget = parsed.inlineWidget as Record<string, unknown> | undefined;
    if (parsed.success === true && widget) {
      return phrase("result.widget.rendered", {
        kind: typeof widget.kind === "string" ? widget.kind : phrase("result.widget.default_kind"),
        title:
          typeof widget.title === "string" ? widget.title : phrase("result.widget.default_title")
      });
    }
    return failurePhrase(parsed.error, "result.widget.failed");
  } catch (error) {
    noteSuppressedError("tool-result-artifact-formatters.formatToolResult#2", error, "probe");
  }
  return null;
}

/** The QA / ready line of the artifact tools; null when the output is not their JSON. */
export function formatArtifactResult(toolName: string, rawOutput: string): DisplayPhrase | null {
  if (!ARTIFACT_RESULT_TOOLS.has(toolName) || !rawOutput.startsWith("{")) return null;
  const boardSummary = whiteboardResultSummary(rawOutput);
  if (boardSummary) return chromePhrase("success", boardSummary);
  try {
    const parsed = JSON.parse(rawOutput) as Record<string, unknown>;
    if (parsed.success === false) return failurePhrase(parsed.error, "result.artifact.failed");
    const quality = parsed.quality as
      { score?: unknown; checks?: unknown; summary?: unknown } | undefined;
    const score = typeof quality?.score === "number" ? quality.score : undefined;
    const checks = Array.isArray(quality?.checks)
      ? (quality.checks as Array<Record<string, unknown>>)
      : [];
    const warnings = checks.filter((check) => check.status === "warn").length;
    const failures = checks.filter((check) => check.status === "fail").length;
    const path = typeof parsed.path === "string" ? ` → ${parsed.path}` : "";
    if (typeof score === "number") {
      const findings =
        failures > 0 || warnings > 0
          ? phrase("result.artifact.qa_findings", { failed: failures, warnings })
          : phrase("result.artifact.qa_clean");
      return chromePhrase("success", phrase("result.artifact.qa", { score, findings, path }));
    }
    if (parsed.success === true) {
      return chromePhrase("success", phrase("result.artifact.ready", { path }));
    }
  } catch (error) {
    noteSuppressedError("tool-result-artifact-formatters.formatToolResult#3", error, "probe");
  }
  return null;
}

/** One " · N …" slot of the board line: empty when the count is zero. */
function boardSlot(key: StepProseKey, count: number): DisplayPhrase | "" {
  return count > 0 ? phrase(key, { count }) : "";
}

/**
 * A whiteboard has no QA score: its markup is renderer-owned and it is never
 * "done". Summarize what changed instead of an "Artifact QA" verdict.
 */
function whiteboardResultSummary(rawOutput: string): DisplayPhrase | null {
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(rawOutput) as Record<string, unknown>;
  } catch (error) {
    noteSuppressedError("tool-result-artifact-formatters.whiteboardResultSummary", error, "probe");
    return null; // not JSON: the generic artifact formatter handles it
  }
  if (parsed.success !== true) return null;
  const quality = parsed.quality as { kind?: unknown } | undefined;
  if (quality?.kind !== "whiteboard-spec") return null;
  const changes = (parsed.changes ?? {}) as Record<string, unknown>;
  const count = (key: string) => (typeof changes[key] === "number" ? changes[key] : 0);
  const hints = Array.isArray(parsed.hints) ? parsed.hints.length : 0;
  // Grouped errors read "17× ops 1, 2 … 17: …": count the items, not the lines.
  const failed = (Array.isArray(parsed.errors) ? parsed.errors : []).reduce<number>(
    (sum, error) => sum + (typeof error === "string" ? Number(/^(\d+)×/.exec(error)?.[1] ?? 1) : 0),
    0
  );
  return phrase(parsed.mode === "updated" ? "result.board.updated" : "result.board.ready", {
    added: boardSlot("result.board.added", count("elementsAdded") + count("framesAdded")),
    edited: boardSlot("result.board.edited", count("elementsUpdated") + count("framesUpdated")),
    removed: boardSlot("result.board.removed", count("elementsRemoved") + count("framesRemoved")),
    failed: boardSlot("result.board.not_applied", failed),
    hints: hints > 0 ? phrase("result.board.hints", { count: hints }) : "",
    path: typeof parsed.path === "string" ? ` → ${parsed.path}` : ""
  });
}
