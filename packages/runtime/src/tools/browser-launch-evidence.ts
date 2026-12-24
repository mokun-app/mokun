/**
 * Which tool calls spawn the bundled Chromium. The Mac client explains the macOS App Management
 * permission just in time from the typed `launchedBrowser` flag on the tool-call record; it
 * does not match tool names or result text itself.
 */

import { parseWebFetchEngineNotice } from "./web/web-fetch-result.js";

/** Tools that start a browser process on every call. */
export function launchesBrowserEveryCall(toolName: string): boolean {
  const name = toolName.toLowerCase();
  if (name.includes("playwright") || name.includes("puppeteer")) return true;
  return name.startsWith("browser_") || name.includes("_browser_");
}

/** The POSIX errno token a launch blocked by App Management leaves in a tool result. */
const LAUNCH_BLOCKED_ERRNO = /\bEPERM\b/;

/**
 * A finished call that provably launched (or tried to launch) a browser: a rendered-tier engine
 * notice on any result, or the blocked-launch errno from a tool that always launches one.
 */
export function finishedCallLaunchedBrowser(toolName: string, result: string): boolean {
  if (parseWebFetchEngineNotice(result)?.rendered === true) return true;
  return launchesBrowserEveryCall(toolName) && LAUNCH_BLOCKED_ERRNO.test(result);
}
