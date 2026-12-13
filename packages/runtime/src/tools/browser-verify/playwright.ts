import type { BrowserVerifyRunOptions } from "./types.js";

import {
  opClass,
  resolveDeadline,
  type LearnedDeadlineSpec
} from "../../utils/learned-deadline.js";
import { applyBundledPlaywrightBrowsersPath } from "./ensure-browsers.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

type PlaywrightModule = typeof import("playwright");

export async function loadPlaywrightModule(): Promise<PlaywrightModule | null> {
  applyBundledPlaywrightBrowsersPath();
  try {
    return await import("playwright");
  } catch {
    try {
      return await import("playwright-core");
    } catch (error) {
      noteSuppressedError("playwright.loadPlaywrightModule", error, "probe");
      return null;
    }
  }
}

/**
 * Page-load deadline when the caller names none: its prior and floor; the shortest and longest a named one may be.
 * @provenance prior
 */
const NAVIGATION_DEFAULT_MS = 15_000;
const NAVIGATION_MIN_MS = 3_000; // @provenance cap
/**
 * Cap of a named or learned page-load deadline: what a page that never loads may cost one verify.
 * @provenance cap
 */
const NAVIGATION_MAX_MS = 60_000;
const WAIT_AFTER_LOAD_DEFAULT_MS = 500;
/**
 * What the style probe may add to a run: the bounded font wait plus one pass over the page's elements.
 * @provenance cap
 */
const STYLE_PROBE_ALLOWANCE_MS = 8_000;
const WAIT_AFTER_LOAD_MAX_MS = 10_000; // @provenance cap

/**
 * How long the page load may take: the caller's `timeoutMs` (clamped), else a
 * deadline learned from how long loads took on this machine (a cold dev server
 * compiles on first request).
 */
function verifyNavigationDeadline(options: BrowserVerifyRunOptions): number | LearnedDeadlineSpec {
  if (options.timeoutMs !== undefined)
    return Math.max(NAVIGATION_MIN_MS, Math.min(NAVIGATION_MAX_MS, options.timeoutMs));
  return {
    key: opClass("browser-verify", "navigate"),
    priorMs: NAVIGATION_DEFAULT_MS,
    ceilingMs: NAVIGATION_MAX_MS
  };
}

export interface VerifyTimeouts {
  /** The page-load deadline, fixed or learned. */
  navigation: number | LearnedDeadlineSpec;
  /** The per-step timeout of interactions: interactions cap a step at 8 s, so a learned load deadline contributes its prior. */
  timeoutMs: number;
  waitAfterLoadMs: number;
}

export function verifyTimeouts(options: BrowserVerifyRunOptions): VerifyTimeouts {
  const navigation = verifyNavigationDeadline(options);
  return {
    navigation,
    timeoutMs: typeof navigation === "number" ? navigation : navigation.priorMs,
    waitAfterLoadMs: Math.max(
      0,
      Math.min(WAIT_AFTER_LOAD_MAX_MS, options.waitAfterLoadMs ?? WAIT_AFTER_LOAD_DEFAULT_MS)
    )
  };
}

/**
 * Hard ceiling for a whole verify run: generous over the sum of per-step
 * timeouts, but always bounded (≤180s) so a hung page can never trap the caller.
 */
export function overallVerifyBudgetMs(options: BrowserVerifyRunOptions): number {
  const { navigation, waitAfterLoadMs } = verifyTimeouts(options);
  const timeoutMs =
    typeof navigation === "number"
      ? navigation
      : resolveDeadline(navigation.key, {
          floorMs: navigation.priorMs,
          ceilingMs: navigation.ceilingMs,
          priorMs: navigation.priorMs
        }).ms;
  const interactions =
    (options.clicks?.length ?? 0) + (options.fills?.length ?? 0) + (options.keyboard?.length ?? 0);
  return Math.min(
    180_000,
    timeoutMs * 2 +
      waitAfterLoadMs +
      interactions * 9_000 +
      (options.screenshotPath ? 6_000 : 0) +
      (options.styleProbe ? STYLE_PROBE_ALLOWANCE_MS : 0) +
      20_000
  );
}
