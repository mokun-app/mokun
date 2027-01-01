/**
 * One harness check's raw tool JSON as a compact result: verdict, findings and,
 * for a verdict that is partial without a failure, the parts that did not run.
 */

import { isBrowserVerificationInfrastructureFailure } from "./evidence/browser-verify-infrastructure-failure.js";
import { truncate } from "../utils/text-utils.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import type {
  AutoVerifyCheckResult,
  AutoVerifyFinding,
  AutoVerifyNotChecked
} from "./harness-auto-verify.js";
import { extractPathFromCheckOutput } from "./verification-enablement.js";

// @provenance design
const MAX_FINDINGS_PER_CHECK = 4;
// @provenance design
const MAX_SUMMARY_CHARS = 220;
// @provenance design
const MAX_NOT_CHECKED_REASON_CHARS = 120;

function collapseAndClip(text: string, limit = MAX_SUMMARY_CHARS): string {
  const trimmed = text.replace(/\s+/g, " ").trim();
  return trimmed.length <= limit ? trimmed : truncate(trimmed, limit - 1, "…");
}

/** The fields of a check's JSON reply that carry findings. */
interface RawCheckReport {
  findings?: Array<{ severity?: string; message?: string; file?: string }>;
  failed_checks?: string[];
  checks?: Array<{
    check?: string;
    success?: boolean;
    skipped?: boolean;
    output?: string;
    evidence?: string;
  }>;
  html_path?: string;
  console_errors?: string[];
  evaluate_results?: Array<{
    success?: boolean;
    label?: string;
    expression?: string;
    value?: unknown;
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
}

function addCheckFindings(findings: AutoVerifyFinding[], parsed: RawCheckReport): void {
  for (const check of parsed.checks ?? []) {
    if (check.skipped || check.success !== false || !check.check) continue;
    const output = typeof check.output === "string" ? check.output : "";
    const file = check.evidence ? undefined : extractPathFromCheckOutput(output);
    const detail = check.evidence || collapseAndClip(output, 160);
    findings.push({
      severity: "error",
      message: detail ? `${check.check}: ${detail}` : `${check.check} failed`,
      ...(file ? { file } : {})
    });
  }
  if (findings.length === 0) {
    for (const name of parsed.failed_checks ?? []) {
      if (!name.trim()) continue;
      findings.push({ severity: "error", message: `${name.trim()} failed` });
    }
  }
}

/** Assertion, click, keyboard and console failures of a browser check. */
function addBrowserFindings(findings: AutoVerifyFinding[], parsed: RawCheckReport): void {
  const browserFile = parsed.html_path?.trim();
  for (const result of parsed.evaluate_results ?? []) {
    if (result.success !== false) continue;
    const label = result.label?.trim() || result.expression?.trim() || "browser assertion";
    const detail = result.error?.trim() || `value=${JSON.stringify(result.value)}`;
    findings.push({
      severity: "error",
      message: `Assertion failed: ${label} (${detail})`,
      ...(browserFile ? { file: browserFile } : {})
    });
  }
  for (const result of parsed.click_results ?? []) {
    if (result.success !== false) continue;
    findings.push({
      severity: "error",
      message: `Click failed: ${result.description ?? result.selector ?? "unknown control"}${result.error ? ` (${result.error.split("\n")[0]})` : ""}`,
      ...(browserFile ? { file: browserFile } : {})
    });
  }
  for (const result of parsed.keyboard_results ?? []) {
    if (result.success !== false) continue;
    findings.push({
      severity: "error",
      message: `Keyboard action failed: ${result.description ?? result.key ?? "unknown key"}${result.error ? ` (${result.error.split("\n")[0]})` : ""}`,
      ...(browserFile ? { file: browserFile } : {})
    });
  }
  for (const error of parsed.console_errors ?? []) {
    if (!error.trim()) continue;
    findings.push({
      severity: "error",
      message: `Console error: ${error.trim()}`,
      ...(browserFile ? { file: browserFile } : {})
    });
  }
}

function uniqueFindings(findings: AutoVerifyFinding[]): AutoVerifyFinding[] {
  const seen = new Set<string>();
  return findings
    .filter((finding) => {
      const key = `${finding.file ?? ""}:${finding.message}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, MAX_FINDINGS_PER_CHECK);
}

function parseFindings(raw: string): AutoVerifyFinding[] {
  try {
    const parsed = JSON.parse(raw) as RawCheckReport;
    const findings = (parsed.findings ?? [])
      .filter((f) => typeof f.message === "string" && f.message.trim())
      .map((f) => ({
        ...(f.severity ? { severity: f.severity } : {}),
        message: f.message!.trim(),
        ...(f.file ? { file: f.file } : {})
      }));
    addCheckFindings(findings, parsed);
    addBrowserFindings(findings, parsed);
    return uniqueFindings(findings);
  } catch (error) {
    noteSuppressedError("auto-verify-result.parseFindings", error, "probe");
    return [];
  }
}

interface VerdictParts {
  partial?: boolean;
  failed_checks?: unknown[];
  summary?: string;
  checks?: Array<{
    check?: string;
    skipped?: boolean;
    skipReason?: string;
    notApplicable?: boolean;
    cut?: string;
  }>;
}

/** Every part was skipped because the project has nothing for it: there was nothing to check. */
function nothingApplies({ checks = [] }: VerdictParts): boolean {
  return checks.length > 0 && checks.every((part) => part.skipped && part.notApplicable);
}

/**
 * What a verdict that is partial with nothing failed did not check. Whatever
 * flag its skipped parts carry (could not start, cut), no code edit turns them
 * into a pass, so the verdict is "not checked", never a failure. A part the
 * project has nothing for (`notApplicable`: no tsconfig, no eslint config) is
 * a disk fact, not unchecked work, and is not listed.
 */
function notCheckedParts(check: string, parsed: VerdictParts): AutoVerifyNotChecked[] {
  if (parsed.partial !== true || (parsed.failed_checks?.length ?? 0) > 0) return [];
  const parts = (parsed.checks ?? [])
    .filter((part) => part.skipped === true && part.notApplicable !== true && part.check)
    .map((part) => ({
      check: part.check!,
      reason: collapseAndClip(part.skipReason ?? part.cut ?? "", MAX_NOT_CHECKED_REASON_CHARS)
    }));
  if (parts.length > 0) return parts;
  return [{ check, reason: collapseAndClip(parsed.summary ?? "", MAX_NOT_CHECKED_REASON_CHARS) }];
}

export function buildCheckResult(check: string, raw: string): AutoVerifyCheckResult {
  let success = false;
  let summary = "Check completed.";
  let notChecked: AutoVerifyNotChecked[] = [];
  let skipped = isBrowserVerificationInfrastructureFailure(raw);
  try {
    const parsed = JSON.parse(raw) as VerdictParts & { success?: boolean };
    success = parsed.success === true;
    skipped ||= nothingApplies(parsed);
    if (typeof parsed.summary === "string" && parsed.summary.trim()) {
      summary = parsed.summary.trim();
    }
    notChecked = success ? [] : notCheckedParts(check, parsed);
  } catch {
    summary = collapseAndClip(raw);
  }
  if (skipped) {
    return {
      check,
      success: true,
      skipped: true,
      summary: collapseAndClip(summary),
      findings: []
    };
  }
  const findings = parseFindings(raw);
  return {
    check,
    success,
    summary: collapseAndClip(summary),
    findings,
    ...(findings.length === 0 && notChecked.length > 0 ? { notChecked } : {})
  };
}

/**
 * Changed HTML that the project's own server renders is never loaded as a
 * static page. It is reported once as not checked (a `skipped` result carrying
 * `notChecked`, so no gate reads it as a failure) and the model verifies it
 * through the running project; `devServerUrls` are the chat's live origins.
 */
export function servedSourceResult(
  files: readonly string[],
  devServerUrls: readonly string[]
): AutoVerifyCheckResult | null {
  if (files.length === 0) return null;
  const reason = collapseAndClip(
    devServerUrls.length > 0
      ? `rendered by the project's server; verify through the running dev server ${devServerUrls.join(", ")}`
      : "rendered by the project's server; verify through its running dev server",
    MAX_NOT_CHECKED_REASON_CHARS
  );
  return {
    check: "workspace_web_smoke",
    success: true,
    skipped: true,
    summary: `${files.length} served source file(s) not loaded as a static page.`,
    findings: [],
    notChecked: files.map((file) => ({ check: file, reason }))
  };
}
