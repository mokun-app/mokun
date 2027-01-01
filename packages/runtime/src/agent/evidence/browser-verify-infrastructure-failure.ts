/**
 * Browser-verify infrastructure failures (Harness plane).
 *
 * Missing Playwright package / Chromium executable is an environment class —
 * not a product defect. One classifier feeds acceptance soft-skip, evidence
 * `skip`, harness allPassed, and done/todo gates so callers do not invent
 * per-site `if (playwright)` branches.
 */

import { leadingJsonText } from "../../utils/json-in-text.js";

export const BROWSER_VERIFY_INFRA_MESSAGE =
  "BROWSER VERIFY UNAVAILABLE (Mokun infrastructure): Playwright Chromium is not available. " +
  "Automated browser checks are skipped — not a product failure. " +
  "For a local page Mokun runs the static web smoke instead (`static_fallback`); if it passed, ask the user to hard-reload their browser. " +
  "Do NOT npm-install playwright into the user project, search outside the workspace, or chase " +
  "playwright install via shell — Mokun installs browsers in its own runtime context.";

const INFRA_ERROR_RE =
  /executable doesn['’]?t exist|browser.*not found|failed to launch|playwright is not installed|failed to (?:start|launch).*server|listen eperm/i;

export function looksLikeBrowserInfrastructureError(text: string): boolean {
  return INFRA_ERROR_RE.test(text);
}

/** Parsed shape used by evidence / harness / acceptance soft-skip. */
export function isBrowserVerificationInfrastructureFailure(raw: string): boolean {
  try {
    const parsed = JSON.parse(leadingJsonText(raw)) as {
      failure_class?: string;
      playwright_available?: boolean;
      error?: string;
      summary?: string;
    };
    if (parsed.failure_class === "product") return false;
    if (parsed.failure_class === "infrastructure") return true;
    // Missing Playwright module historically used playwright_available:false.
    if (parsed.playwright_available === false) return true;
    return looksLikeBrowserInfrastructureError(`${parsed.error ?? ""} ${parsed.summary ?? ""}`);
  } catch {
    return looksLikeBrowserInfrastructureError(raw);
  }
}
