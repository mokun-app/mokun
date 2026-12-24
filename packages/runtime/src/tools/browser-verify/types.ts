import type { FakeCamera } from "./fake-camera.js";
import type { BrowserContext } from "playwright";

import type { DesignDevice } from "../../contracts/design-devices.js";
import type { RawPageCapture } from "../../design/design-website-page-script.js";

export interface BrowserVerifyEvaluate {
  expression: string;
  label?: string;
}

export interface BrowserVerifyClick {
  selector: string;
  description?: string;
  wait_after_ms?: number;
}

/** Fill / type into an input, textarea, or contenteditable. */
export interface BrowserVerifyFill {
  selector: string;
  text: string;
  description?: string;
  wait_after_ms?: number;
  /** When true (default), clear existing value before typing. */
  clear?: boolean;
}

export interface BrowserVerifyKeyboardAction {
  key: string;
  description?: string;
  hold_ms?: number;
  wait_after_ms?: number;
  evaluate_after?: BrowserVerifyEvaluate[];
}

/** Device views a verify run can load a page at. */
export type VerifyDevice = Exclude<DesignDevice, "fit">;

/** `prefers-color-scheme` values a verify run can load a page with. */
export type VerifyColorScheme = "light" | "dark";

export interface BrowserVerifyRunOptions {
  url: string;
  noConsoleErrors?: boolean;
  evaluate?: BrowserVerifyEvaluate[];
  /**
   * Soft seed expressions run after load wait, before load asserts.
   * Failures are reported but do not fail the run — use for empty initial states.
   */
  seedEvaluate?: BrowserVerifyEvaluate[];
  clicks?: BrowserVerifyClick[];
  fills?: BrowserVerifyFill[];
  keyboard?: BrowserVerifyKeyboardAction[];
  waitAfterLoadMs?: number;
  timeoutMs?: number;
  /** Save a PNG screenshot to this absolute path before closing the page. */
  screenshotPath?: string;
  /** When true and the run fails, capture screenshotPathOnFail. */
  screenshotOnFail?: boolean;
  /** Absolute path prepared for fail/on-demand screenshot. */
  screenshotPathOnFail?: string;
  /** Include a compact a11y/DOM snapshot in the result. */
  includeSnapshot?: boolean;
  /**
   * Workspace key for warm Chromium reuse. When set, the browser process is
   * pooled; pages remain one-shot.
   */
  warmKey?: string;
  /**
   * Playwright storageState JSON (cookies + origins) the verify context starts
   * from — the browser pane's sealed snapshot, so assertions run against the
   * state the agent explored instead of a blank profile.
   */
  storageStateJson?: string;
  /** Extra cookie seed applied after context creation (the pane jar, read-only). */
  applyState?: (context: BrowserContext) => Promise<void>;
  /** Re-check console/page errors after click interactions (default true when clicks present). */
  recheckConsoleAfterClicks?: boolean;
  /** Evaluate expressions run after click interactions (e.g. post-start wiring checks). */
  postClickEvaluate?: BrowserVerifyEvaluate[];
  /** Load the page at this device view (`contracts/design-devices.ts` presets). Absent = the browser's default window. */
  device?: VerifyDevice;
  /** Load the page with this `prefers-color-scheme`. Absent = the browser's own. */
  colorScheme?: VerifyColorScheme;
  /** The camera the page finds (`fake-camera.ts`). Absent = none. */
  camera?: FakeCamera;
  /** A deck page: open it at this slide (1-based) instead of sheeting every slide for the screenshot. */
  deckSlide?: number;
  /** Measure the loaded page's computed styles (`style_capture`) for a comparison with another page. */
  styleProbe?: boolean;
}

/** What a verify run did with a deck page (`[data-deck]` of `[data-slide]`); absent for any other page. */
export interface BrowserVerifyDeckInfo {
  slides: number;
  /** `slide` was asked for: the slide the stage then showed. */
  shown?: number;
  /** The screenshot is contact sheets of this many slides, in this many files. */
  sheet_slides?: number;
  sheets?: number;
  note?: string;
}

export interface BrowserConsoleMessage {
  type: string;
  text: string;
  location?: BrowserSourceLocation;
}

export interface BrowserSourceLocation {
  url?: string;
  lineNumber?: number;
  columnNumber?: number;
}

export interface BrowserPageError {
  message: string;
  stack?: string;
  location?: BrowserSourceLocation;
}

export interface BrowserVerifyEvaluateResult {
  expression: string;
  label?: string;
  /** Set on checks that ran after the interactions; load-phase checks carry none. */
  phase?: "post_click";
  success: boolean;
  value?: unknown;
  error?: string;
}

export interface BrowserVerifyClickResult {
  selector: string;
  description?: string;
  success: boolean;
  error?: string;
  /**
   * True when a compound auto-recipe selector had no visible match and was
   * skipped. success stays true so hidden chrome (nav-toggle) is not a product failure.
   */
  skipped?: boolean;
  /** "none" when the click left the page byte-identical (a dead control, or one that acts elsewhere). */
  effect?: "none";
  note?: string;
}

export interface BrowserVerifyFillResult {
  selector: string;
  description?: string;
  success: boolean;
  error?: string;
}

export interface BrowserVerifyKeyboardResult {
  key: string;
  description?: string;
  success: boolean;
  /**
   * True when the key's evaluate_after checks did not confirm on a canvas app.
   * Synthetic Playwright key events do not reliably reach a requestAnimationFrame
   * game loop, so an unconfirmed movement is reported as a non-fatal warning
   * (success stays true) rather than a hard failure the model would chase.
   */
  soft_failed?: boolean;
  note?: string;
  evaluate_results: BrowserVerifyEvaluateResult[];
  error?: string;
}

/**
 * Root-cause-first summary of a verify run, built FOR small local models: the
 * one error that matters (with its source file:line) is surfaced above the
 * repetitive warning noise, so the model fixes the cause instead of chasing
 * downstream symptoms.
 */
export interface VerifyDiagnosis {
  root_cause?: { message: string; source?: string };
  /** Console warnings grouped by signature, most frequent first ("38× …"). */
  collapsed_warnings: string[];
  advice?: string;
}

/** What the device view measured on the loaded page: the page is wider than the screen when `scroll_width` passes `viewport_width`. */
export interface DeviceOverflow {
  viewport_width: number;
  scroll_width: number;
  horizontal_overflow: boolean;
  /** With an overflow: the outermost elements past the right edge (`overflow-culprits.ts`). */
  culprits?: string[];
}

export interface BrowserVerifyRunResult {
  success: boolean;
  url: string;
  page_title?: string;
  diagnosis?: VerifyDiagnosis;
  console_messages: BrowserConsoleMessage[];
  console_errors: string[];
  /** Headless-denied APIs (pointer lock, fullscreen, autoplay) — not verify failures. */
  environment_console_noise?: string[];
  page_errors: BrowserPageError[];
  evaluate_results: BrowserVerifyEvaluateResult[];
  /** Soft seed results — failures do not flip success. */
  seed_results?: BrowserVerifyEvaluateResult[];
  click_results: BrowserVerifyClickResult[];
  fill_results?: BrowserVerifyFillResult[];
  keyboard_results: BrowserVerifyKeyboardResult[];
  playwright_available: boolean;
  /**
   * Environment / tooling failure (missing Chromium, etc.) — not a product defect.
   * Harness maps this to evidence `skip` and does not burn QA nudge budget.
   */
  failure_class?: "infrastructure" | "product";
  screenshot_path?: string;
  /** A deck's contact sheets (the first is `screenshot_path`). */
  screenshot_paths?: string[];
  deck?: BrowserVerifyDeckInfo;
  /** Compact a11y / interactive-element tree (inspect mode or snapshot: true). */
  a11y_snapshot?: string;
  /** Device view only: the loaded page's measured width against the screen's. */
  device_overflow?: DeviceOverflow;
  /** `styleProbe` only: the raw style measurements, counted by the caller and never reported as they are. */
  style_capture?: RawPageCapture;
  warm_browser?: boolean;
  post_click_console_errors?: string[];
  /** Synthetic canvas pointerdown/move/up when a canvas is present. */
  canvas_pointer_probe?: { ran: boolean; error?: string };
  error?: string;
  install_hint?: string;
}
