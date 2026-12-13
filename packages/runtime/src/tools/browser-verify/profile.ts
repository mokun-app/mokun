/**
 * Verify vs inspect profiles for workspace_browser_verify — same runner,
 * different defaults. Inspect is for visual/layout debugging; verify is for
 * evidence/done-gate.
 *
 * Screenshots are never required for verify evidence. Failures use console /
 * evaluate / DOM results. Capture only when the caller asks (`screenshot:true`
 * or `mode:"inspect"`). User-pasted screenshots remain the primary vision path
 * when the serving stack has mmproj.
 */

export type BrowserVerifyMode = "verify" | "inspect";

export interface BrowserVerifyProfileDefaults {
  mode: BrowserVerifyMode;
  screenshot: boolean;
  /** Capture a screenshot when the run fails even if screenshot was not requested. */
  screenshotOnFail: boolean;
  /** Compact a11y/DOM tree in the result. */
  snapshot: boolean;
  /** Merge thin structural recipes when the call is shallow. */
  autoBehavioralRecipe: boolean;
}

export function normalizeBrowserVerifyMode(raw: unknown): BrowserVerifyMode {
  if (typeof raw === "string" && raw.trim().toLowerCase() === "inspect") return "inspect";
  return "verify";
}

export function resolveBrowserVerifyProfile(
  mode: BrowserVerifyMode,
  overrides: {
    screenshot?: boolean;
    snapshot?: boolean;
    autoBehavioralRecipe?: boolean;
  } = {}
): BrowserVerifyProfileDefaults {
  if (mode === "inspect") {
    return {
      mode,
      screenshot: overrides.screenshot !== false,
      // Inspect already captures on request; do not also force fail-shots.
      screenshotOnFail: false,
      snapshot: overrides.snapshot !== false,
      autoBehavioralRecipe: overrides.autoBehavioralRecipe === true
    };
  }
  return {
    mode,
    screenshot: overrides.screenshot === true,
    // Verify evidence is console/asserts — auto fail-shots would inject
    // vision into text-only local loads (mmproj 500 + prefix break).
    screenshotOnFail: false,
    snapshot: overrides.snapshot === true,
    autoBehavioralRecipe: overrides.autoBehavioralRecipe !== false
  };
}
