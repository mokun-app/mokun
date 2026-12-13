/**
 * What the pointer and form actions share: turning a target into something to
 * act on, and the answer a finished action gives (what was hit, how the page
 * looks now).
 */

import type { Locator, Page } from "playwright";
import type { PaneActionOutcome } from "./browser-pane-actions.js";
import { describePageAfterAction, joinDetail } from "./browser-pane-page-state.js";
import {
  describeBrowserPaneTarget,
  resolveBrowserPaneTarget,
  validateBrowserPaneTarget,
  type ResolvedTarget
} from "./browser-pane-targets.js";
import type { BrowserPaneTarget, BrowserPaneViewport } from "./browser-pane-types.js";

/** A target that exists: its human label and the locator or point it resolved to. */
export interface LocatedTarget {
  label: string;
  resolved: Exclude<ResolvedTarget, { kind: "missing" }>;
}

/** Validate and resolve `input`; `error` is the sentence the model sees. */
export async function locateTarget(
  page: Page,
  input: BrowserPaneTarget | undefined,
  viewport: BrowserPaneViewport
): Promise<LocatedTarget | { error: string }> {
  const validated = validateBrowserPaneTarget(input, viewport);
  if (!validated.ok) return { error: validated.error };
  const resolved = await resolveBrowserPaneTarget(page, validated);
  if (resolved.kind === "missing") return { error: resolved.error };
  return { label: describeBrowserPaneTarget(validated.target), resolved };
}

/**
 * The success answer: `notes` first (what the resolver or the action itself
 * has to say), then the page-state line read from `probe` (the element whose
 * flags are worth reporting).
 */
export async function answerAction(
  page: Page,
  label: string,
  probe: Locator | undefined,
  ...notes: Array<string | undefined>
): Promise<PaneActionOutcome> {
  const detail = joinDetail(...notes, await describePageAfterAction(page, probe));
  return { ok: true, label, ...(detail ? { detail } : {}) };
}

/** The note a resolved locator carries ("3 elements match …; used the first"). */
export function resolutionNote(located: LocatedTarget): string | undefined {
  return located.resolved.kind === "locator" ? located.resolved.detail : undefined;
}
