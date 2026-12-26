/** Text helpers shared by the pane's actions and their answers. */

import { latinEquivalentCutIndex, latinEquivalentLength } from "../../utils/text-segmentation.js";
import { unknownErrorMessage } from "../../utils/unknown-error.js";
import { redactBrowserPaneUrl } from "./browser-pane-url-redaction.js";

/** First line of a Playwright error — the call log below it is noise for a model. */
export function conciseError(error: unknown): string {
  const message = unknownErrorMessage(error);
  return (message.split("\n")[0] ?? message)
    .replace(/^\w+\.\w+:\s*/, "")
    .replace(/https?:\/\/[^\s"'<>)]+/g, redactBrowserPaneUrl)
    .trim();
}

/** Cap page text at `maxChars` Latin-character equivalents without splitting a grapheme. */
export function capText(text: string, maxChars: number): { text: string; truncated: boolean } {
  if (latinEquivalentLength(text) <= maxChars) return { text, truncated: false };
  return { text: text.slice(0, latinEquivalentCutIndex(text, maxChars)), truncated: true };
}
