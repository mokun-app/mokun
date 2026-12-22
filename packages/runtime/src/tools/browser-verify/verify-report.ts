/** The structured JSON a verify run reports: summary, next step and loop-brake fields. */

import { staticFallbackNextStep, type StaticSmokeFallback } from "./static-smoke-fallback.js";
import type { VerifyFailureAssessment } from "./verify-loop-trackers.js";
import type { RecipeMergeReport } from "./verify-recipe.js";
import { EPHEMERAL_URL_WARNING } from "./verify-target.js";
import type { BrowserVerifyRunResult, VerifyColorScheme, VerifyDevice } from "./types.js";
import type { CompareReport } from "./verify-compare.js";
import { verifyDeviceViewport } from "./verify-device.js";
import { trimTrailing } from "../../utils/char-trim.js";

export interface VerifyReportInput {
  result: BrowserVerifyRunResult;
  mode: string;
  ephemeral: boolean;
  target: { url: string; htmlPath?: string; ephemeralPort: number | null };
  /** Workspace-relative screenshot path, when the run produced one. */
  screenshotRel: string | undefined;
  /** Workspace-relative contact sheets of a deck (the first is `screenshotRel`). */
  screenshotRels?: string[];
  behavioralComplete: boolean;
  infraUnavailable: boolean;
  staticFallback: StaticSmokeFallback | undefined;
  merge: RecipeMergeReport;
  failure: VerifyFailureAssessment;
  /** The device view the page was loaded at, when one was asked for. */
  device?: VerifyDevice;
  /** The `prefers-color-scheme` the page was loaded with, when one was asked for. */
  color_scheme?: VerifyColorScheme;
  /** What the page's camera showed (`FakeCamera.shows`). */
  camera?: string;
  /** `compare_to`: the style comparison with a second page. */
  compare?: CompareReport;
}

const DECK_SHEET_HINT =
  "Deck contact sheets: every slide as a numbered tile (left to right, top to bottom), a quick overview of layout, empty slides and clipping. Pass slide: N for one slide as a normal screenshot.";

function buildFailureSummary(input: VerifyReportInput): string {
  const { result, infraUnavailable, target } = input;
  const { rootCause, rootSource } = input.failure;
  if (infraUnavailable) {
    return result.install_hint ?? result.error ?? "Browser verify unavailable (infrastructure).";
  }
  if (rootCause) {
    return (
      `Browser verify failed — ROOT CAUSE: "${rootCause.message}"${rootSource ? ` at ${rootSource}` : ""}.` +
      (result.diagnosis && result.diagnosis.collapsed_warnings.length > 0
        ? ` (${result.diagnosis.collapsed_warnings.length} warning group(s) below are likely downstream of it, not separate bugs.)`
        : "")
    );
  }
  const reason = trimTrailing(result.error ?? "assertions failed", ".", true);
  return `Browser verify failed${target.htmlPath ? ` (${target.htmlPath})` : ""}: ${reason}.`;
}

function buildFailureNextStep(input: VerifyReportInput): string {
  const { infraUnavailable, staticFallback } = input;
  const { rootCause, rootSource } = input.failure;
  if (infraUnavailable) return staticFallbackNextStep(staticFallback);
  if (rootCause) {
    return (
      `Fix the ROOT CAUSE first: "${rootCause.message}"${rootSource ? ` — read ${rootSource} and fix it there` : ""}. ` +
      `Do NOT chase the collapsed warnings until this error is gone, then re-verify once.`
    );
  }
  return "Fix console errors / failed assertions, then re-run workspace_browser_verify once.";
}

function buildCompareNextStep(compare: CompareReport): string {
  if (compare.error) return `The comparison did not run: ${compare.error}`;
  return compare.identical
    ? "The two pages use the same measured values. Report that and stop."
    : "Reconcile the differences in `compare` that are drift from compare_to; name the deliberate ones to the user. One comparison is enough; re-run it only after a change.";
}

function buildNextStep(input: VerifyReportInput): string {
  if (!input.result.success) return buildFailureNextStep(input);
  if (input.compare) return buildCompareNextStep(input.compare);
  return input.behavioralComplete
    ? "If this completes the task, report the result to the user and stop. Otherwise continue implementation."
    : "Re-run with behavioral clicks/fill/evaluate until behavioral_complete is true.";
}

function buildMergeFields(merge: RecipeMergeReport) {
  return merge.recipeMerged &&
    (merge.autoMergedAsserts.length > 0 || merge.autoMergedInteractions.length > 0)
    ? {
        auto_merged: true,
        auto_merged_asserts: merge.autoMergedAsserts.map((item) => ({
          phase: item.phase,
          ...(item.label ? { label: item.label } : {})
        })),
        auto_merged_interactions: merge.autoMergedInteractions
      }
    : { auto_merged: false as const };
}

function buildTip(input: VerifyReportInput): string {
  if (input.infraUnavailable) {
    return "Browser verify is Mokun infrastructure — do not npm-install Playwright into the user project.";
  }
  const { merge } = input;
  const mergeTip =
    merge.recipeMerged && merge.autoMergedAsserts.length > 0
      ? ` Auto-merged recipe asserts: ${merge.autoMergedAsserts
          .map((a) => `${a.phase}:${a.label ?? "assert"}`)
          .join(", ")}. Load-phase runs before clicks; post_interaction after.`
      : "";
  return (
    "Use workspace_browser_verify (one call) — NOT MCP Playwright navigate to ephemeral URLs. " +
    "Evidence is console + evaluate + clicks (screenshots optional). " +
    "mode:inspect or screenshot:true only when a pixel check helps and vision is available. " +
    "Pass fill for inputs; clicks for buttons. " +
    "Empty initial states: use seed_evaluate to set sample state, or put content asserts in post_click_evaluate only." +
    mergeTip
  );
}

function buildSummary(input: VerifyReportInput): string {
  const { result, behavioralComplete, target } = input;
  if (!result.success) return buildFailureSummary(input);
  if (input.compare) {
    return `Page loaded${target.htmlPath ? ` (${target.htmlPath})` : ""}; style comparison with ${input.compare.compare_to} in \`compare\`.`;
  }
  return behavioralComplete
    ? `Behavioral browser verify passed${target.htmlPath ? ` (${target.htmlPath})` : ""}.`
    : `Page loaded but behavioral verify incomplete — add clicks/fill/evaluate or re-run (auto-recipe merged when possible).`;
}

export function buildVerifyReport(input: VerifyReportInput): string {
  const { result, target, failure } = input;
  return JSON.stringify({
    ...result,
    mode: input.mode,
    ...(input.device ? { device: input.device, viewport: verifyDeviceViewport(input.device) } : {}),
    ...(input.color_scheme ? { color_scheme: input.color_scheme } : {}),
    ...(input.camera ? { camera: input.camera } : {}),
    ...(input.screenshotRel
      ? {
          screenshot_path: input.screenshotRel,
          screenshot_hint: input.screenshotRels
            ? DECK_SHEET_HINT
            : "Screenshot saved for optional review. Vision auto-attach only when the serving stack supports images; otherwise rely on console/asserts or a user-attached screenshot."
        }
      : {}),
    ...(input.screenshotRels ? { screenshot_paths: input.screenshotRels } : {}),
    ...(input.compare ? { compare: input.compare } : {}),
    ephemeral_server: input.ephemeral,
    url_reusable: !input.ephemeral,
    ...(input.ephemeral
      ? {
          verified_url: target.url,
          ephemeral_port: target.ephemeralPort,
          warning: EPHEMERAL_URL_WARNING
        }
      : { url: target.url }),
    behavioral_complete: input.behavioralComplete,
    ...(input.staticFallback ? { static_fallback: input.staticFallback } : {}),
    ...buildMergeFields(input.merge),
    verify_loop: {
      failure_count_same_signature: failure.failureCount,
      failure_attempts: failure.failAttemptCount,
      fixating: failure.fixating,
      thrashing: failure.thrashing
    },
    ...(failure.fixating ? { evidence_waiver: "verify_fixation" as const } : {}),
    summary: buildSummary(input),
    html_path: target.htmlPath,
    tip: buildTip(input),
    next_step: buildNextStep(input)
  });
}
