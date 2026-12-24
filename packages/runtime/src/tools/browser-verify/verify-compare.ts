/**
 * `compare_to` of `workspace_browser_verify`: the page under test (a mockup)
 * and a second page (the running product's route) loaded at the same device
 * size through the one verify run, their computed styles counted by the
 * website capture's counting, the differences reported grouped by kind next to
 * both pictures. Report only — a second page that cannot be measured is said in
 * `error` and never fails the verify of the first.
 */

import type { RawPageCapture } from "../../design/design-website-page-script.js";
import { summarizeCapture } from "../../design/design-website-tokens.js";
import { unknownErrorMessage } from "../../utils/unknown-error.js";
import { runBrowserVerify } from "../browser-verify-runner.js";
import { resolveStaticPageRoot } from "../workspace/workspace-static-serve.js";
import { compareStyleTokens, type StyleComparison } from "./style-compare.js";
import type { WorkspaceBrowserVerifyOptions } from "./verify-options.js";
import { planScreenshotPaths } from "./verify-screenshots.js";
import type { VisionNoteWording } from "./verify-vision.js";
import { resolveTargetUrl } from "./verify-target.js";

export interface CompareReport extends Partial<StyleComparison> {
  compare_to: string;
  error?: string;
  /** Workspace-relative pictures, the page under test first. */
  screenshot_paths?: string[];
  note?: string;
}

export const COMPARE_NOTE =
  "target = the page under test, compare_to = the other page, both loaded at the same size. A role entry (button font-size) gives each page's most frequent value for that element role; a page entry gives the values only that page uses, strongest first. Differences are measurements, not defects: a deliberate design change stays, drift from the product gets fixed.";

/** The vision note for the two pictures, in the order they are attached. */
export const COMPARE_WORDING: VisionNoteWording = {
  label: "Comparison picture attached for vision (first the page under test, then compare_to)",
  hint: "compare the two layouts directly on the next turn.\nDo not start a second browser session just to view these screenshots."
};

/** What the page under test contributes: its measurements and its picture. */
export interface CompareTarget {
  style: RawPageCapture | undefined;
  screenshotAbs: string | undefined;
}

/** The counting wants capture metadata a comparison does not use. */
const NO_CAPTURE_META = { url: "", finalUrl: "", capturedAt: "" };

/** The measurements of two captures compared by the one counting, `target` being the page under test. */
export function compareCaptures(target: RawPageCapture, other: RawPageCapture): StyleComparison {
  return compareStyleTokens(
    summarizeCapture(target, NO_CAPTURE_META),
    summarizeCapture(other, NO_CAPTURE_META)
  );
}

/** `compare_to` is an address (http, file) or a page path in the workspace or a granted folder. */
async function resolveCompareTarget(options: WorkspaceBrowserVerifyOptions, compareTo: string) {
  const isAddress = /^(?:https?|file):/i.test(compareTo);
  if (isAddress) return resolveTargetUrl(options.workspaceRoot, { url: compareTo });
  const page = resolveStaticPageRoot(options.workspaceRoot, compareTo, options.grantRoots);
  const target = await resolveTargetUrl(page.root, { htmlPath: page.htmlPath ?? compareTo });
  if (target.ok && page.displayPath) target.htmlPath = page.displayPath;
  return target;
}

export async function compareWithPage(
  options: WorkspaceBrowserVerifyOptions,
  compareTo: string,
  target: CompareTarget
): Promise<{ report: CompareReport; screenshotAbs?: string }> {
  const fail = (error: string) => ({ report: { compare_to: compareTo, error } });
  if (!target.style) return fail("the page under test could not be measured");
  const resolved = await resolveCompareTarget(options, compareTo);
  if (!resolved.ok) return fail(resolved.summary);
  try {
    const { screenshotPath } = await planScreenshotPaths(options.workspaceRoot, {
      screenshot: true,
      screenshotOnFail: false
    });
    const run = await runBrowserVerify({
      url: resolved.url,
      warmKey: options.workspaceRoot,
      styleProbe: true,
      noConsoleErrors: false,
      ...(screenshotPath ? { screenshotPath } : {}),
      ...(options.device ? { device: options.device } : {}),
      ...(options.colorScheme ? { colorScheme: options.colorScheme } : {}),
      ...(options.timeoutMs !== undefined ? { timeoutMs: options.timeoutMs } : {}),
      ...(options.waitAfterLoadMs !== undefined
        ? { waitAfterLoadMs: options.waitAfterLoadMs }
        : {}),
      ...(options.paneState?.storageStateJson
        ? { storageStateJson: options.paneState.storageStateJson }
        : {}),
      ...(options.paneState?.applyState ? { applyState: options.paneState.applyState } : {})
    });
    if (!run.style_capture) return fail(run.error ?? "the page could not be measured");
    const comparison = compareCaptures(target.style, run.style_capture);
    return {
      report: { compare_to: resolved.htmlPath ?? resolved.url, ...comparison, note: COMPARE_NOTE },
      ...(run.screenshot_path ? { screenshotAbs: run.screenshot_path } : {})
    };
  } catch (error) {
    return fail(unknownErrorMessage(error));
  } finally {
    await resolved.ephemeralServer?.close();
  }
}
