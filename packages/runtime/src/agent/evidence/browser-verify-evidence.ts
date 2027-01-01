/**
 * What a verify run proved: surface errors, behavioral completeness, the
 * fixation waiver and the repeat-success nudge.
 */

import { leadingJsonText } from "../../utils/json-in-text.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

export function hasSurfaceErrorEvidence(result: {
  console_errors?: string[];
  post_click_console_errors?: string[];
  evaluate_results?: Array<{
    success?: boolean;
    label?: string;
    expression?: string;
    value?: unknown;
    error?: string;
  }>;
}): boolean {
  if ((result.console_errors?.length ?? 0) > 0) return true;
  if ((result.post_click_console_errors?.length ?? 0) > 0) return true;
  // Structure only: a failed assert or an evaluate that threw. What the page
  // says in its own words (in any language) is not read.
  return (result.evaluate_results ?? []).some(
    (item) => item.success === false || Boolean(item.error?.trim())
  );
}

export function isBehavioralComplete(result: {
  success?: boolean;
  console_errors?: string[];
  post_click_console_errors?: string[];
  click_results?: Array<{ success?: boolean }>;
  fill_results?: Array<{ success?: boolean }>;
  keyboard_results?: Array<{ success?: boolean }>;
  evaluate_results?: Array<{
    success?: boolean;
    label?: string;
    expression?: string;
    value?: unknown;
    error?: string;
  }>;
}): boolean {
  const clicks = result.click_results ?? [];
  const fills = result.fill_results ?? [];
  const evaluates = result.evaluate_results ?? [];
  const keyboard = result.keyboard_results ?? [];
  if (!result.success) return false;
  if (hasSurfaceErrorEvidence(result)) return false;
  if (
    clicks.length === 0 &&
    fills.length === 0 &&
    keyboard.length === 0 &&
    evaluates.length === 0
  ) {
    return false;
  }
  return (
    clicks.every((item) => item.success !== false) &&
    fills.every((item) => item.success !== false) &&
    keyboard.every((item) => item.success !== false) &&
    evaluates.every((item) => item.success !== false)
  );
}

/** Exported for unit tests — behavioral_complete gate. */
export function isBehavioralVerifyComplete(
  result: Parameters<typeof isBehavioralComplete>[0]
): boolean {
  return isBehavioralComplete(result);
}

export type BrowserVerifyEvidenceWaiver = "verify_fixation";

export function parseBrowserVerifyEvidenceWaiver(raw: string): BrowserVerifyEvidenceWaiver | null {
  try {
    const parsed = JSON.parse(leadingJsonText(raw)) as {
      evidence_waiver?: unknown;
      verify_loop?: { fixating?: unknown; thrashing?: unknown };
    };
    if (parsed.evidence_waiver === "verify_fixation") return "verify_fixation";
    if (parsed.verify_loop?.fixating === true || parsed.verify_loop?.thrashing === true) {
      return "verify_fixation";
    }
  } catch (error) {
    // unreadable
    noteSuppressedError("browser-verify-evidence.parseBrowserVerifyEvidenceWaiver", error, "probe");
  }
  return null;
}

/** True when browser-verify JSON should record as evidence skip (not product fail). */
export function shouldRecordBrowserVerifyAsEvidenceSkip(raw: string): boolean {
  return parseBrowserVerifyEvidenceWaiver(raw) === "verify_fixation";
}
