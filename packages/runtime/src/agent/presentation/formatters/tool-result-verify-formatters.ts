/**
 * Summaries of verification results (browser verify, web smoke, quality scan,
 * project verify, post-write follow-up diagnostics) for the GUI and history.
 */

import { truncate } from "../../../utils/text-utils.js";
import { formatFindingsPreview, type RankableFinding } from "../../../tools/finding-priority.js";
import { parseJsonLenient } from "../../dialect/json-repair.js";
import { phrase, textPhrase } from "../../../display-catalog/render-phrase.js";
import type { DisplayPhrase } from "../../../contracts/presentation-types.js";
import {
  cappedPhrase,
  chromePhrase,
  joinPhrases,
  linesOf
} from "../../../tools/tool-result/result-phrase.js";
import { noteSuppressedError } from "../../../utils/unknown-error.js";

type BrowserVerifyOutput = {
  success?: boolean;
  behavioral_complete?: boolean;
  summary?: string;
  error?: string;
  next_step?: string;
  auto_merged?: boolean;
  auto_merged_asserts?: Array<{ phase?: string; label?: string }>;
  failure_class?: string;
  playwright_available?: boolean;
  install_hint?: string;
  console_errors?: string[];
  evaluate_results?: Array<{
    success?: boolean;
    label?: string;
    expression?: string;
    error?: string;
  }>;
  click_results?: Array<{
    success?: boolean;
    description?: string;
    selector?: string;
    error?: string;
  }>;
  keyboard_results?: Array<{
    success?: boolean;
    description?: string;
    key?: string;
    error?: string;
  }>;
};

/** The answer when no browser could run at all; null for a run that checked something. */
function browserUnavailablePhrase(parsed: BrowserVerifyOutput): DisplayPhrase | null {
  const infra =
    parsed.failure_class === "infrastructure" ||
    (parsed.playwright_available === false && Boolean(parsed.install_hint));
  if (!infra) return null;
  const detail =
    parsed.summary?.trim() || parsed.install_hint?.trim() || parsed.error?.trim() || undefined;
  return chromePhrase(
    "warning",
    phrase("result.verify.browser_unavailable", {
      detail:
        detail === undefined ? phrase("result.verify.default_infra_detail") : truncate(detail, 400)
    })
  );
}

/** One line per failed assertion, click, key press and console error. */
function browserCheckFailures(
  parsed: BrowserVerifyOutput,
  consoleErrorLines: readonly string[]
): DisplayPhrase[] {
  const failures: DisplayPhrase[] = [];
  const unknown = phrase("result.default_unknown");
  const failure = (
    key: "assertion" | "click" | "keyboard" | "console",
    label: string | DisplayPhrase
  ) => failures.push(phrase(`result.verify.${key}`, { label }));
  for (const result of parsed.evaluate_results ?? []) {
    if (result.success === false)
      failure("assertion", result.label ?? result.expression ?? unknown);
  }
  for (const result of parsed.click_results ?? []) {
    if (result.success === false)
      failure("click", result.description ?? result.selector ?? unknown);
  }
  for (const result of parsed.keyboard_results ?? []) {
    if (result.success === false) failure("keyboard", result.description ?? result.key ?? unknown);
  }
  for (const error of consoleErrorLines) failure("console", error.trim());
  return failures;
}

function formatBrowserVerifyResult(rawOutput: string): DisplayPhrase | null {
  if (!rawOutput.trimStart().startsWith("{")) return null;
  const parsedResult = parseJsonLenient(rawOutput, {
    extractFromProse: true,
    expectRoot: "object"
  });
  if (!parsedResult.ok) return null;
  try {
    const parsed = parsedResult.value as BrowserVerifyOutput;
    const unavailable = browserUnavailablePhrase(parsed);
    if (unavailable) return unavailable;
    const consoleErrorLines = (parsed.console_errors ?? []).filter((line) => line.trim());
    const passed = parsed.success === true && consoleErrorLines.length === 0;
    const failures = browserCheckFailures(parsed, consoleErrorLines);
    const next =
      typeof parsed.next_step === "string" && parsed.next_step.trim()
        ? phrase("result.verify.next_clause", { text: truncate(parsed.next_step.trim(), 280) })
        : "";
    const merged =
      parsed.auto_merged === true && Array.isArray(parsed.auto_merged_asserts)
        ? phrase("result.verify.merged_clause", {
            list: (parsed.auto_merged_asserts as Array<{ phase?: string; label?: string }>)
              .slice(0, 4)
              .map((a) => `${a.phase ?? "?"}:${a.label ?? "assert"}`)
              .join("; ")
          })
        : "";
    const body = phrase("result.verify.browser", {
      status: phrase(passed ? "result.verify.browser_passed" : "result.verify.browser_failed"),
      detail: parsed.summary?.trim() || parsed.error?.trim() || phrase("result.verify.no_summary"),
      behavioral: passed
        ? phrase(
            parsed.behavioral_complete === true
              ? "result.verify.behavioral_passed"
              : "result.verify.behavioral_incomplete"
          )
        : "",
      failed:
        failures.length > 0
          ? phrase("result.verify.failed_clause", {
              list: joinPhrases("result.layout.semicolons", failures.slice(0, 4))
            })
          : "",
      merged,
      next
    });
    return cappedPhrase(chromePhrase(passed ? "success" : "failure", body), 1_200);
  } catch (error) {
    noteSuppressedError(
      "tool-result-verify-formatters.formatBrowserVerifyResult",
      error,
      "best-effort"
    );

    return null;
  }
}

/** A summary that is either the tool's own text or a catalog default. */
function textOrPhrase(detail: string | DisplayPhrase): DisplayPhrase {
  return typeof detail === "string" ? textPhrase(detail) : detail;
}

/** One failed check of a scan or smoke run: its name (or the default) and the first of its output. */
function checkRow(check: string | undefined, output: string | DisplayPhrase): DisplayPhrase {
  return phrase("result.verify.check_row", {
    check: check ?? phrase("result.default_check"),
    output
  });
}

function formatWebSmokeResult(rawOutput: string): DisplayPhrase | null {
  if (!rawOutput.startsWith("{")) return null;
  try {
    const parsed = JSON.parse(rawOutput) as {
      success?: boolean;
      summary?: string;
      html_path?: string;
      checks?: Array<{ check?: string; success?: boolean; skipped?: boolean; output?: string }>;
    };
    const kind = parsed.success === true ? "success" : "failure";
    const detail = parsed.summary?.trim() || phrase("result.verify.smoke_finished");
    const failed = (parsed.checks ?? []).filter((c) => c.success === false);
    if (failed.length === 0) return cappedPhrase(chromePhrase(kind, detail), 800);
    const failDetail = joinPhrases(
      "result.layout.bars",
      failed
        .slice(0, 3)
        .map((c) =>
          checkRow(
            c.check,
            (c.output ?? "").replace(/\s+/g, " ").trim() || phrase("result.default_failed")
          )
        )
    );
    return cappedPhrase(
      chromePhrase(
        kind,
        phrase("result.verify.detail_with_failures", { detail, failures: failDetail })
      ),
      1_200
    );
  } catch (error) {
    noteSuppressedError("tool-result-verify-formatters.formatWebSmokeResult", error, "probe");
    return null;
  }
}

function coerceRankableFindings(value: unknown): RankableFinding[] {
  if (!Array.isArray(value)) return [];
  const out: RankableFinding[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const row = item as Record<string, unknown>;
    out.push({
      ...(typeof row.severity === "string" ? { severity: row.severity } : {}),
      ...(typeof row.rule === "string" ? { rule: row.rule } : {}),
      ...(typeof row.message === "string" ? { message: row.message } : {}),
      ...(typeof row.file === "string" ? { file: row.file } : {}),
      ...(typeof row.line === "number" ? { line: row.line } : {})
    });
  }
  return out;
}

export function formatFollowUpDiagnostics(rawOutput: string): DisplayPhrase | null {
  if (!rawOutput.startsWith("{")) return null;
  try {
    const parsed = JSON.parse(rawOutput) as {
      success?: boolean;
      path?: string;
      additions?: number;
      deletions?: number;
      follow_up_diagnostics?: Array<{ path?: string; message?: string; nextAction?: string }>;
    };
    if (parsed.success === false || !Array.isArray(parsed.follow_up_diagnostics)) return null;
    const stats =
      typeof parsed.additions === "number" || typeof parsed.deletions === "number"
        ? ` (${parsed.additions ?? 0}+, ${parsed.deletions ?? 0}-)`
        : "";
    const details = parsed.follow_up_diagnostics
      .slice(0, 3)
      .map((item) => item.message?.trim())
      .filter((item): item is string => Boolean(item))
      .join(" | ");
    const nextAction = parsed.follow_up_diagnostics.find((item) => item.nextAction)?.nextAction;
    return cappedPhrase(
      phrase("result.verify.follow_up", {
        path: typeof parsed.path === "string" ? parsed.path : phrase("result.default_file"),
        stats,
        details: details || phrase("result.verify.post_write_failed"),
        next: nextAction ? phrase("result.verify.follow_up_next", { action: nextAction }) : ""
      }),
      1_200
    );
  } catch (error) {
    noteSuppressedError("tool-result-verify-formatters.formatFollowUpDiagnostics", error, "probe");
    return null;
  }
}

/** GUI/history summary — never fall through to 200-char mid-JSON truncate. */
function formatQualityScanResult(rawOutput: string): DisplayPhrase | null {
  if (!rawOutput.startsWith("{")) return null;
  try {
    const parsed = JSON.parse(rawOutput) as {
      success?: boolean;
      summary?: string;
      error_count?: number;
      warning_count?: number;
      findings?: unknown;
    };
    const kind = parsed.success === true ? "success" : "failure";
    const detail =
      parsed.summary?.trim() ||
      phrase(
        parsed.success === true ? "result.verify.quality_passed" : "result.verify.quality_failed"
      );
    const findings = coerceRankableFindings(parsed.findings);
    if (findings.length === 0) return cappedPhrase(chromePhrase(kind, detail), 800);
    // On failure, show errors first; on pass, keep a short warning sample.
    const preview = formatFindingsPreview(findings, {
      limit: parsed.success === false ? 8 : 4
    });
    return cappedPhrase(
      chromePhrase(kind, linesOf([textOrPhrase(detail), textPhrase(preview)])),
      1_600
    );
  } catch (error) {
    noteSuppressedError("tool-result-verify-formatters.formatQualityScanResult", error, "probe");
    return null;
  }
}

function formatVerifyProjectResult(rawOutput: string): DisplayPhrase | null {
  if (!rawOutput.startsWith("{")) return null;
  try {
    const parsed = JSON.parse(rawOutput) as {
      success?: boolean;
      summary?: string;
      failed_checks?: string[];
      checks?: Array<{ check?: string; success?: boolean; output?: string }>;
    };
    const kind = parsed.success === true ? "success" : "failure";
    const detail = parsed.summary?.trim() || phrase("result.verify.project_finished");
    const failed = (parsed.checks ?? []).filter((c) => c.success === false);
    if (failed.length === 0) return cappedPhrase(chromePhrase(kind, detail), 800);
    const failBlocks = failed.slice(0, 3).map((c) => {
      const output = (c.output ?? "").trim();
      // Keep blocker lines (errors) when quality-scan output is multi-line.
      const lines = output
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean);
      const errorLines = lines.filter((line) => line.startsWith("[error]"));
      const keep =
        errorLines.length > 0
          ? [lines[0], ...errorLines.slice(0, 4)].filter(Boolean).join(" | ")
          : lines.slice(0, 3).join(" | ");
      return checkRow(c.check, keep || phrase("result.default_failed"));
    });
    return cappedPhrase(chromePhrase(kind, linesOf([textOrPhrase(detail), ...failBlocks])), 1_600);
  } catch (error) {
    noteSuppressedError("tool-result-verify-formatters.formatVerifyProjectResult", error, "probe");
    return null;
  }
}

/** The verification tools' summaries; null when `toolName` is none of them or the output is not their JSON. */
export function formatVerificationResult(
  toolName: string,
  rawOutput: string
): DisplayPhrase | null {
  if (toolName === "workspace_browser_verify" || toolName === "behavioral_verify") {
    return formatBrowserVerifyResult(rawOutput);
  }
  if (toolName === "workspace_web_smoke") return formatWebSmokeResult(rawOutput);
  if (toolName === "workspace_quality_scan") return formatQualityScanResult(rawOutput);
  if (toolName === "workspace_verify_project") return formatVerifyProjectResult(rawOutput);
  return null;
}
