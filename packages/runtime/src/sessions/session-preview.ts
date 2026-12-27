import { markdownToPlainText } from "../utils/markdown-plain-text.js";
import { authoredAnswerText } from "../utils/authored-answer-text.js";
import { latinEquivalentCutIndex } from "../utils/text-segmentation.js";

/** Budget of the one-line list preview, in Latin-character equivalents. @provenance design */
const PREVIEW_BUDGET = 200;
/** Source characters read per answer before the budget is surely met, markers included. @provenance cap */
const PREVIEW_SOURCE_SPAN = PREVIEW_BUDGET * 6;

const IMAGE_RE = /!\[[^\]\n]*\]\([^)\n]*\)/gu;
const LINK_RE = /\[([^\]\n]*)\]\([^)\n]*\)/gu;
const FENCE_LINE = /^ {0,3}(?:`{3,}|~{3,})/u;

/** The prose lines of `text`: no code fences or their content, no table rows. */
function proseLines(text: string): string[] {
  const lines: string[] = [];
  let inFence = false;
  let span = 0;
  for (const line of text.split(/\r\n?|\n/u)) {
    if (FENCE_LINE.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence || line.trimStart().startsWith("|")) continue;
    lines.push(line);
    span += line.length;
    if (span >= PREVIEW_SOURCE_SPAN) break;
  }
  return lines;
}

/** The start of an answer as one plain line: markup and code dropped, cut inside the budget. */
export function previewOfAnswer(text: string): string {
  const prose = proseLines(text).join("\n").replace(IMAGE_RE, "").replace(LINK_RE, "$1");
  const flat = markdownToPlainText(prose).replace(/\s+/gu, " ").trim();
  return flat.slice(0, latinEquivalentCutIndex(flat, PREVIEW_BUDGET)).trimEnd();
}

interface PreviewMessage {
  role: string;
  text: string;
  audience?: unknown;
}

/**
 * The preview a chat's list row carries: the start of its newest assistant message
 * with visible text. Tool results, thinking and harness-only messages never count.
 * Null when the chat has no answer yet.
 */
export function previewOfMessages(messages: readonly PreviewMessage[]): string | null {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const message = messages[i]!;
    if (message.role !== "assistant" || message.audience === "control") continue;
    if (typeof message.text !== "string") continue;
    const preview = previewOfAnswer(authoredAnswerText(message));
    if (preview) return preview;
  }
  return null;
}
