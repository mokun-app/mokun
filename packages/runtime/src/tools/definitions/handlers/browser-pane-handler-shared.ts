/**
 * What the `browser` tool's handler modules share: the session deps, the JSON
 * answers every action builds, and the readers of an answer already built.
 */

import type { ImageAttachment } from "../../../image/types.js";
import { noteSuppressedError } from "../../../utils/unknown-error.js";
import { isRecord } from "../../../utils/unknown-record.js";
import { currentToolCallSignal } from "../../../utils/tool-call-context.js";
import type { BrowserPaneActionResult } from "../../browser-pane/browser-pane-types.js";
import type { BrowserPaneHost } from "../../browser-pane/browser-pane-host.js";
import type { LocalFileResolver } from "../../browser-pane/browser-pane-local-files.js";
import type { BrowserPaneToolAction } from "../browser-pane-tools.js";

export interface BrowserPaneToolDeps {
  sessionId?: string;
  /** Workspace root for the workflow store (`.mokun/workflows/`); absent disables workflows. */
  workspaceRoot?: string;
  /** Which local files the agent may open: the workspace and granted folders. */
  resolveLocalFile?: LocalFileResolver;
  attachImageFromPath?: (sessionId: string, sourcePath: string) => Promise<ImageAttachment>;
  /** A durable per-chat copy of a tool image: its path, or the given path when none can be kept. */
  keepToolImage?: (sessionId: string, sourcePath: string) => Promise<string>;
  /** The browser of the other `engine`, when this chat has made one: a call without a page names where one is open. */
  otherBrowser?: () => BrowserPaneHost | undefined;
  /** False when the live model cannot see images: the screenshot stays a path. */
  visionAvailable?: boolean;
}

export function failure(action: string, error: string): string {
  return JSON.stringify({ success: false, action, error });
}

export function respond(
  action: BrowserPaneToolAction,
  result: BrowserPaneActionResult,
  extra: Record<string, unknown> = {}
): string {
  return JSON.stringify({
    success: result.ok,
    action,
    url: result.url,
    title: result.title,
    ...(result.detail ? { detail: result.detail } : {}),
    ...(result.error ? { error: result.error } : {}),
    ...(result.tabChange ? { tabChange: result.tabChange } : {}),
    ...(result.pageErrors ? { pageErrors: result.pageErrors } : {}),
    ...(result.downloads ? { downloads: result.downloads } : {}),
    ...extra
  });
}

/** `sentence` as the answer's `userChangedPage`, in the JSON head. */
export function withUserChangedPage(response: string, sentence: string): string {
  const { json, tail } = splitResponse(response);
  return json ? `${JSON.stringify({ ...json, userChangedPage: sentence })}${tail}` : response;
}

/** The answer of a call the user stopped. */
export function stopped(action: string): string {
  return failure(action, "Stopped: the turn was cancelled.");
}

/** `work`, or {@link stopped} the moment the turn is aborted (work let go keeps running). */
export function untilStopped(action: string, work: Promise<string>): Promise<string> {
  const signal = currentToolCallSignal();
  if (!signal) return work;
  if (signal.aborted) return Promise.resolve(stopped(action));
  return new Promise<string>((resolve, reject) => {
    const onAbort = (): void => resolve(stopped(action));
    signal.addEventListener("abort", onAbort, { once: true });
    work.then(resolve, reject).finally(() => signal.removeEventListener("abort", onAbort));
  });
}

/** The answer's first line is its JSON; whatever follows (vision note and marker) is the tail. */
export function splitResponse(response: string): {
  json: Record<string, unknown> | undefined;
  tail: string;
} {
  const lineEnd = response.indexOf("\n");
  const head = lineEnd < 0 ? response : response.slice(0, lineEnd);
  const tail = lineEnd < 0 ? "" : response.slice(lineEnd);
  try {
    const parsed: unknown = JSON.parse(head);
    return { json: isRecord(parsed) ? parsed : undefined, tail };
  } catch (error) {
    noteSuppressedError("browser-pane-handler-shared.split-response", error, "probe");
    return { json: undefined, tail };
  }
}

export function responseSuccess(response: string): boolean {
  return splitResponse(response).json?.success === true;
}

export function responseFailureDetail(response: string): string {
  const error = splitResponse(response).json?.error;
  return typeof error === "string" && error ? error : "the step failed";
}

/** The agent's view of the tabs: id, 0-based position, title, url, active. */
export function tabList(host: BrowserPaneHost): Array<Record<string, unknown>> {
  return (host.state()?.tabs ?? []).map((tab, index) => ({
    tab: tab.id,
    index,
    title: tab.title,
    url: tab.url,
    active: tab.active,
    ...(tab.crashed ? { crashed: true } : {})
  }));
}
