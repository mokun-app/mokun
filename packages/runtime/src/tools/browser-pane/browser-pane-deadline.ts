/**
 * Timeouts of the Playwright calls behind the pane's actions, learned per
 * operation class.
 */

import { failOpenBounds, withLearnedRequest } from "../../utils/deadline.js";
import { opClass, resolveDeadline } from "../../utils/learned-deadline.js";
import {
  BROWSER_PANE_ACTION_TIMEOUT_MS,
  BROWSER_PANE_NAVIGATION_TIMEOUT_MS
} from "./browser-pane-types.js";

/**
 * Playwright calls whose timeout is learned per operation class. Keys carry the
 * operation only, never a URL or host. The prior is the former constant, and a
 * deadline only grows from it (`failOpenBounds`): Playwright's actionability
 * wait is a ceiling on a stall, so a faster machine gains nothing from less.
 */
export type PaneOperation = "navigate" | "action" | "read";

const PANE_OPERATION_PRIOR_MS: Readonly<Record<PaneOperation, number>> = {
  navigate: BROWSER_PANE_NAVIGATION_TIMEOUT_MS,
  action: BROWSER_PANE_ACTION_TIMEOUT_MS,
  read: BROWSER_PANE_ACTION_TIMEOUT_MS
};

/** The timeout an operation of this class gets right now. */
export function paneDeadlineMs(operation: PaneOperation): number {
  return resolveDeadline(
    opClass("browser", operation),
    failOpenBounds(PANE_OPERATION_PRIOR_MS[operation])
  ).ms;
}

/** Run one Playwright call with its learned timeout. */
export function withPaneDeadline<T>(
  operation: PaneOperation,
  run: (timeoutMs: number) => Promise<T>
): Promise<T> {
  return withLearnedRequest(
    opClass("browser", operation),
    failOpenBounds(PANE_OPERATION_PRIOR_MS[operation]),
    run
  );
}
