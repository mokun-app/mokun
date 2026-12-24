/**
 * `compareMockupWithApp`: a code session's mockup page against the running
 * route of the app it is a mockup of, at the Canvas's current device. The
 * comparison is `workspace_browser_verify`'s `compare_to` core
 * (`tools/browser-verify/verify-compare.ts`) — one implementation, run here for
 * the user; this file only validates the request, applies the address policy
 * (`design-compare-url.ts`) and turns the report into what the Canvas shows:
 * both pictures and the differences in plain words. Report only; nothing is
 * written to the page. Failures are typed (`designFailure`), never thrown.
 */

import { readFile } from "node:fs/promises";
import path from "node:path";

import { designFailure } from "../../design/design-error.js";
import { workspaceBrowserVerify } from "../../tools/workspace/workspace-browser-verify.js";
import { parseVerifyDevice } from "../../tools/browser-verify/verify-device.js";
import type { CompareReport } from "../../tools/browser-verify/verify-compare.js";
import { noteSuppressedError, unknownErrorMessage } from "../../utils/unknown-error.js";
import { isRecord } from "../../utils/unknown-record.js";
import { resolveCodeMockupPage, type CodeMockupPage } from "../design-code-page.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import type { IpcActionResult } from "../protocol.js";
import { listDifferences } from "./design-compare-differences.js";
import { checkCompareUrl } from "./design-compare-url.js";

const handled = (result: unknown): IpcActionResult => ({ handled: true, result });

/**
 * Longest address accepted.
 * @provenance cap
 */
const MAX_URL_LENGTH = 2048;

interface CompareArgs {
  ref: string;
  url: string;
  confirmedHost?: string;
  device?: "phone" | "tablet" | "desktop";
}

function parseArgs(params: unknown): CompareArgs | null {
  if (!isRecord(params)) return null;
  const { ref, url, confirmedHost } = params;
  if (typeof ref !== "string" || !ref.trim()) return null;
  if (typeof url !== "string" || !url.trim() || url.length > MAX_URL_LENGTH) return null;
  if (confirmedHost !== undefined && typeof confirmedHost !== "string") return null;
  const device = parseVerifyDevice(params.device);
  if (device === "invalid") return null;
  return {
    ref,
    url,
    ...(confirmedHost ? { confirmedHost } : {}),
    ...(device ? { device } : {})
  };
}

/** A `compare` the verify report wrote always names the page it was compared with. */
export function isCompareReport(value: unknown): value is CompareReport {
  return isRecord(value) && typeof value.compare_to === "string";
}

/** The `compare` of a verify report; undefined when the report has none. */
function compareOf(report: string): { compare?: CompareReport; summary?: string } {
  try {
    const parsed: unknown = JSON.parse(report);
    if (!isRecord(parsed)) return {};
    const compare = isCompareReport(parsed.compare) ? parsed.compare : undefined;
    return {
      ...(compare ? { compare } : {}),
      ...(typeof parsed.summary === "string" ? { summary: parsed.summary } : {})
    };
  } catch (error) {
    noteSuppressedError("design-compare-app.report", error, "probe");
    return {};
  }
}

const failed = (detail: string) => handled(designFailure("compare_failed", {}, { detail }));

async function readPicture(root: string, relative: string): Promise<string> {
  return (await readFile(path.join(root, relative))).toString("base64");
}

async function run(page: CodeMockupPage, url: string, args: CompareArgs): Promise<IpcActionResult> {
  let report: string;
  try {
    report = await workspaceBrowserVerify({
      workspaceRoot: page.projectRoot,
      htmlPath: page.ref,
      compareTo: url,
      visionAvailable: false,
      ...(args.device ? { device: args.device } : {})
    });
  } catch (error) {
    return failed(unknownErrorMessage(error));
  }
  const { compare, summary } = compareOf(report);
  if (!compare) return failed(summary ?? "no comparison was produced");
  if (compare.error) return failed(compare.error);
  const [mockupShot, appShot] = compare.screenshot_paths ?? [];
  if (!mockupShot || !appShot || !compare.differences) return failed("no pictures were produced");
  try {
    const coreOmitted = Object.values(compare.omitted ?? {}).reduce((sum, n) => sum + n, 0);
    const listed = listDifferences(compare.differences, coreOmitted);
    return handled({
      success: true,
      identical: compare.identical === true,
      ...listed,
      appUrl: compare.compare_to,
      mockupPngBase64: await readPicture(page.projectRoot, mockupShot),
      appPngBase64: await readPicture(page.projectRoot, appShot)
    });
  } catch (error) {
    return failed(unknownErrorMessage(error));
  }
}

export async function compareMockupWithApp(
  deps: IpcServerDeps,
  params: unknown
): Promise<IpcActionResult> {
  const args = parseArgs(params);
  if (!args) return handled(designFailure("invalid_params"));
  let page: CodeMockupPage;
  try {
    page = resolveCodeMockupPage(deps, deps.store.getState().sessionId, args.ref);
  } catch {
    return handled(designFailure("page_not_found"));
  }
  const checked = await checkCompareUrl(args.url, args.confirmedHost);
  if (!checked.ok) {
    return handled(
      checked.code === "compare_host_unconfirmed"
        ? designFailure(checked.code, { host: checked.host }, { host: checked.host })
        : designFailure(checked.code)
    );
  }
  return run(page, checked.url, args);
}
