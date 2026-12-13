/**
 * `browserPaneCompareBefore`: the "before" the pane took of the active page
 * (`tools/browser-pane/browser-pane-baseline-trigger.ts`) against that page
 * now, at the same device. It answers in the Canvas compare's shape
 * (`compareMockupWithApp`, differences named by `design-compare-differences.ts`),
 * with the before on the "mockup" side and the page now on the "app" side, so
 * both clients show it in the compare view they have. The two measurements go
 * through the verify core's one counting (`compareCaptures`). Report only.
 */

import { designFailure } from "../../design/design-error.js";
import {
  baselineKey,
  BrowserPaneBaselines
} from "../../tools/browser-pane/browser-pane-baselines.js";
import type { PaneCapture } from "../../tools/browser-pane/browser-pane-capture.js";
import type { BaselineDevice, Baseline } from "../../tools/browser-pane/browser-pane-baselines.js";
import { compareCaptures } from "../../tools/browser-verify/verify-compare.js";
import { unknownErrorMessage } from "../../utils/unknown-error.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import type { IpcMethodMap } from "../protocol/method-map.js";
import { listDifferences } from "./design-compare-differences.js";

export type CompareBeforeResult = IpcMethodMap["browserPaneCompareBefore"]["result"];

/** What the comparison needs of the pane (`BrowserPaneHost`). */
export interface ComparePane {
  tools: { capturePage(): Promise<PaneCapture | null> };
}

const refusal = (code: string, error: string): CompareBeforeResult => ({
  success: false,
  code,
  error
});

/** The answer for a stored `before` and the page `now`; both are at the same device. */
export function beforeAfterAnswer(before: Baseline, now: PaneCapture): CompareBeforeResult {
  const comparison = compareCaptures(before.style, now.style);
  const coreOmitted = Object.values(comparison.omitted ?? {}).reduce((sum, n) => sum + n, 0);
  return {
    success: true,
    identical: comparison.identical,
    ...listDifferences(comparison.differences, coreOmitted),
    appUrl: now.url,
    mockupPngBase64: before.png.toString("base64"),
    appPngBase64: now.png.toString("base64"),
    beforeAt: before.at,
    device: before.device
  };
}

export async function compareBeforeWithNow(
  deps: Pick<IpcServerDeps, "store" | "agentController">,
  pane: ComparePane,
  remote: boolean
): Promise<CompareBeforeResult> {
  if (remote)
    return refusal("local_only", "The before and after is compared from this computer only.");
  try {
    const now = await pane.tools.capturePage();
    if (!now) return refusal("no_page", "No page is open, or a dialog is waiting on it.");
    const device: BaselineDevice = now.device;
    const key = baselineKey(now.url, device);
    const store = new BrowserPaneBaselines(
      deps.agentController.workspaceRoot,
      deps.store.getState().sessionId
    );
    const before = key ? store.load(key) : null;
    if (!before) return refusal("no_baseline", "There is no earlier picture of this page.");
    return beforeAfterAnswer(before, now);
  } catch (error) {
    return designFailure("compare_failed", {}, { detail: unknownErrorMessage(error) });
  }
}
