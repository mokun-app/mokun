/**
 * Why a Playwright action on an element failed. The call log under the first
 * error line records what the actionability checks saw on their last retry
 * (an element covering the target, a disabled or hidden target); a bare
 * "Timeout exceeded" throws that away. The log is Playwright's own structured
 * vocabulary, so matching it is language-free.
 */

import { redactBrowserPaneUrl } from "./browser-pane-url-redaction.js";
import { truncate } from "../../utils/text-utils.js";
import { unknownErrorMessage } from "../../utils/unknown-error.js";

/** @provenance cap */
const REASON_MAX_CHARS = 200;

interface Reason {
  pattern: RegExp;
  say: (line: string) => string;
}

/** What a log line can say; the latest line that says one is what the target looked like last. */
const REASONS: readonly Reason[] = [
  {
    pattern: /intercepts pointer events/,
    say: (line) =>
      `${line.trim().replace(/^-\s*/, "")} — dismiss it (Escape or its close button) or act on it instead`
  },
  { pattern: /element is not enabled/, say: () => "the element is disabled" },
  {
    pattern: /element is not visible/,
    say: () =>
      "the element is not visible (hidden, collapsed or zero-sized): open or scroll to its section first"
  },
  {
    pattern: /outside of the viewport/,
    say: () => "the element is outside the viewport and could not be scrolled in"
  },
  { pattern: /element is not stable/, say: () => "the element keeps moving (animation)" },
  { pattern: /element is not editable/, say: () => "the element is read-only" },
  {
    pattern: /element was detached/,
    say: () => "the page replaced the element while acting; snapshot again"
  }
];

function callLog(message: string): string[] {
  const lines = message.split("\n");
  const start = lines.findIndex((line) => line.trim() === "Call log:");
  return start < 0 ? [] : lines.slice(start + 1);
}

/** The reason the last actionability retry gave, if the log holds one. */
export function actionFailureReason(error: unknown): string | undefined {
  const log = callLog(unknownErrorMessage(error));
  for (let index = log.length - 1; index >= 0; index -= 1) {
    const line = log[index]!;
    const reason = REASONS.find((candidate) => candidate.pattern.test(line));
    if (reason) {
      return truncate(
        reason.say(line).replace(/https?:\/\/[^\s"'<>)]+/g, redactBrowserPaneUrl),
        REASON_MAX_CHARS
      );
    }
  }
  const waited = log.some((line) => /waiting for locator/.test(line));
  return waited && !log.some((line) => /locator resolved to/.test(line))
    ? "no matching element appeared"
    : undefined;
}

/** `<prefix>: <first error line>[. Why: <reason>.]` */
export function explainActionFailure(prefix: string, error: unknown, firstLine: string): string {
  const reason = actionFailureReason(error);
  const head = firstLine.replace(/\.$/, "");
  return reason ? `${prefix}: ${head}. Why: ${reason}.` : `${prefix}: ${firstLine}`;
}
