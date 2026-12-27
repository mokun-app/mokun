/**
 * Stored rows written in shapes the live path no longer produces: fixed harness lines without a
 * notice kind, and answers that still carry tool-call markup.
 */
import type { StoreMessage } from "../../contracts/store-message.js";
import { hasXmlToolCallMarkup, stripXmlToolCallMarkup } from "./formatters/xml-tool-markup.js";

/**
 * Whole lines, compared after trimming and lower-casing, that were harness chrome. Only lines
 * the runtime itself wrote belong here: never a pattern, which would hide a user's words.
 */
const HIDDEN_NOTICE_LINES: ReadonlySet<string> = new Set([
  "↩ session restored",
  "generation stopped by user",
  "generation stopped by user.",
  "generation paused by user.",
  "generation paused by user. press [enter] to resume.",
  "press [enter] to resume"
]);

/** The one hidden line with a slot: the runtime filled in how many exchanges it restored. */
const RESTORED_LINE_RE = /^↩ session restored \(\d+ exchanges?\)\.$/;

function hiddenNotice(message: StoreMessage): StoreMessage {
  if (message.noticeKind || message.audience === "control") return message;
  const line = message.text.trim().toLowerCase();
  if (!HIDDEN_NOTICE_LINES.has(line) && !RESTORED_LINE_RE.test(line)) return message;
  return { ...message, audience: "control" };
}

/** The row shows what a commit would have shown; history keeps reading the authored text. */
function withoutToolMarkup(message: StoreMessage): StoreMessage {
  if (!hasXmlToolCallMarkup(message.text)) return message;
  const text = stripXmlToolCallMarkup(message.text);
  if (text === message.text.trim()) return message;
  return { ...message, text, modelText: message.modelText ?? message.text };
}

/** Returns the input array when nothing changes. */
export function backfillLegacyRows(messages: StoreMessage[]): StoreMessage[] {
  const next = messages.map((message) => {
    if (message.role === "system") return hiddenNotice(message);
    return message.role === "assistant" ? withoutToolMarkup(message) : message;
  });
  return next.some((message, i) => message !== messages[i]) ? next : messages;
}
