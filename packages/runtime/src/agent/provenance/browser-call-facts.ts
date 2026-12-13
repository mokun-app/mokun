/**
 * What a `browser` tool call and its answer say about the page it showed,
 * read from the resolved call (`resolveBrowserPaneCall`, the owner of what an
 * action is) and the answer's `url` field, never from the page's text. The
 * pane holds the user's real sign-ins, so a page that is not served by this
 * machine is somebody else's text and pixels.
 */

import { resolveBatchStepCalls } from "../../tools/browser-pane/browser-pane-batch.js";
import {
  resolveBrowserPaneCall,
  type BrowserPaneCall
} from "../../tools/browser-pane/browser-pane-call.js";
import { normalizeBrowserPaneUrl } from "../../tools/browser-pane/browser-pane-url.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

const LOCAL_PAGE_HOST_RE =
  /^(?:localhost|127(?:\.\d{1,3}){3}|\[?::1\]?|0\.0\.0\.0|[\w-]+\.localhost)$/i;

/** Actions whose answer holds no text the page wrote: tab bookkeeping, sizing, workflow lists. */
const NO_PAGE_CONTENT: ReadonlySet<string> = new Set([
  "tabs",
  "close",
  "close_tab",
  "viewport",
  "record_start",
  "record_stop",
  "list_workflows"
]);

/** An http(s) address that a server other than this machine's answers. */
export function isExternalPageUrl(address: unknown): boolean {
  if (typeof address !== "string") return false;
  try {
    const url = new URL(address);
    return /^https?:$/.test(url.protocol) && !LOCAL_PAGE_HOST_RE.test(url.hostname);
  } catch (error) {
    noteSuppressedError("browser-call-facts.isExternalPageUrl", error, "probe");
    return false;
  }
}

/** The call itself, or the resolved steps of a batch. */
function browserCalls(args: Record<string, unknown>): BrowserPaneCall[] {
  const call = resolveBrowserPaneCall(args);
  if (!call) return [];
  if (call.action !== "batch") return [call];
  return resolveBatchStepCalls(call.steps ?? []).filter(
    (step): step is BrowserPaneCall => step !== undefined
  );
}

/**
 * Addresses a call asks the pane to open (`navigate`, `new_tab`, a batch's
 * navigate step), as the pane resolves them — `workspaceRoot` included, so a
 * scheme-less workspace file is the same `file://` address here as in the tool.
 */
export function browserNavigationUrls(
  args: Record<string, unknown>,
  workspaceRoot?: string
): string[] {
  return browserCalls(args).flatMap((call) => {
    if ((call.action !== "navigate" && call.action !== "new_tab") || !call.url) return [];
    const normalized = normalizeBrowserPaneUrl(
      call.url,
      "agent",
      workspaceRoot ? { workspaceRoot } : {}
    );
    return normalized.ok ? [normalized.url] : [];
  });
}

/** The `url` the answer reports; the first line only, where a vision note may follow the JSON. */
function answeredUrl(content: string): string | undefined {
  try {
    const answer = JSON.parse(content.split("\n", 1)[0] ?? "") as { url?: unknown };
    return typeof answer.url === "string" ? answer.url : undefined;
  } catch (error) {
    noteSuppressedError("browser-call-facts.answeredUrl", error, "probe");
    return undefined;
  }
}

/** The origins of the subframes whose log entries (`console`, `network`) the answer lists. */
function answeredFrameOrigins(content: string): string[] {
  try {
    const answer = JSON.parse(content.split("\n", 1)[0] ?? "") as { entries?: unknown };
    if (!Array.isArray(answer.entries)) return [];
    return answer.entries.flatMap((entry: { frame?: unknown } | null) =>
      typeof entry?.frame === "string" ? [entry.frame] : []
    );
  } catch (error) {
    noteSuppressedError("browser-call-facts.answeredFrameOrigins", error, "probe");
    return [];
  }
}

/**
 * True when the answer names the prompt the page waits on (`waitingOnUser`) —
 * a dialog's message is text the page wrote, whichever action the answer is for.
 */
function carriesPromptText(content: string): boolean {
  try {
    const answer = JSON.parse(content.split("\n", 1)[0] ?? "") as { waitingOnUser?: unknown };
    return typeof answer.waitingOnUser === "string";
  } catch (error) {
    noteSuppressedError("browser-call-facts.carriesPromptText", error, "probe");
    return false;
  }
}

/** True when the answer carries page content (any step of a batch counts) from a non-local page. */
export function browserShowsExternalPage(args: Record<string, unknown>, content: string): boolean {
  const calls = browserCalls(args);
  if (calls.every((call) => NO_PAGE_CONTENT.has(call.action)) && !carriesPromptText(content)) {
    return false;
  }
  return [
    answeredUrl(content),
    ...answeredFrameOrigins(content),
    ...browserNavigationUrls(args)
  ].some(isExternalPageUrl);
}

/** The files a call hands to the page's file input (`upload`), as the call names them. */
export function browserUploadPaths(args: Record<string, unknown>): string[] {
  return browserCalls(args).flatMap((call) => (call.action === "upload" ? (call.files ?? []) : []));
}

/** True when a step of the call returns a screenshot of the page. */
export function browserTakesScreenshot(args: Record<string, unknown>): boolean {
  return browserCalls(args).some((call) => call.action === "screenshot");
}
