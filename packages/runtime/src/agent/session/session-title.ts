/**
 * Session titles — the derived title (first user line), the model title that
 * may replace it, and the guard that keeps nested presentation labels
 * ("Thinking", "Answer", …) out of the sidebar. The store persists the
 * session-root title only.
 *
 * A stored title is "derived" exactly when it equals what
 * {@link deriveSessionTitle} makes of the first user message; only such a
 * title may be replaced by a model title, so a rename (or an earlier model
 * title) is never overwritten and needs no separate origin field.
 */

import { latinEquivalentCutIndex, latinEquivalentLength } from "../../utils/text-segmentation.js";
import { trimEnds, trimLeading, trimTrailing } from "../../utils/char-trim.js";

/** Presentation-step labels that must never be treated as a chat title. */
const PRESENTATION_TITLE_STUBS = new Set([
  "thinking",
  "answer",
  "searched web",
  "generated image",
  "listing",
  "reading",
  "writing",
  "creating file"
]);

/**
 * Sidebar title budget in Latin-character equivalents.
 * @provenance design — one sidebar row at the default width.
 */
const TITLE_BUDGET = 52;

/**
 * Shortest prefix a word-boundary back-off may keep, in Latin equivalents.
 * @provenance design
 */
const TITLE_MIN_PREFIX = 24;

interface TitleSourceMessage {
  role: string;
  text?: string;
}

/** Collapse whitespace and cut to {@link TITLE_BUDGET}, at a space when one is near, grapheme-safe. */
function capTitle(text: string): string | undefined {
  const cleaned = text.replace(/\s+/gu, " ").trim();
  if (!cleaned) return undefined;
  if (latinEquivalentLength(cleaned) <= TITLE_BUDGET) return cleaned;
  const sliced = cleaned.slice(0, latinEquivalentCutIndex(cleaned, TITLE_BUDGET));
  const at = sliced.lastIndexOf(" ");
  const base =
    at > 0 && latinEquivalentLength(sliced.slice(0, at)) > TITLE_MIN_PREFIX
      ? sliced.slice(0, at)
      : sliced;
  return `${base.trimEnd()}…`;
}

/**
 * Derive a short sidebar title from the first user message — first non-empty
 * line, cleaned and capped. Shown until a model title replaces it.
 */
export function deriveSessionTitle(text: string): string | undefined {
  const firstLine =
    text
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find((line) => line.length > 0) ?? "";
  return capTitle(trimTrailing(firstLine.replace(/^#{1,6}\s+/, "").replace(/^["'`]+/, ""), "\"'`"));
}

function firstUserText(messages: readonly TitleSourceMessage[]): string | undefined {
  return messages.find((m) => m.role === "user" && m.text?.trim())?.text;
}

/** True when `title` is absent or still the one derived from the first user message. */
export function sessionTitleIsDerived(
  title: string | undefined,
  messages: readonly TitleSourceMessage[]
): boolean {
  const stored = title?.trim();
  if (!stored || isPresentationTitleStub(stored)) return true;
  const text = firstUserText(messages);
  return text !== undefined && deriveSessionTitle(text) === stored;
}

/**
 * The title in a model's reply: its first non-empty line without markdown
 * markers, surrounding quotes or a closing full stop, capped like a derived
 * title. Undefined when nothing is left.
 */
const FULL_STOPS = ".。．";
const OPENING_QUOTE = /[\p{Pi}\p{Pf}"'`„‚「『《]/u;
const CLOSING_QUOTE = /[\p{Pi}\p{Pf}"'`」』》]/u;
const isOpeningQuote = (unit: string): boolean => OPENING_QUOTE.test(unit);
const isClosingQuote = (unit: string): boolean => CLOSING_QUOTE.test(unit);

export function cleanModelTitle(reply: string): string | undefined {
  const line =
    reply
      .split(/\r?\n/)
      .map((part) => part.trim())
      .find((part) => part.length > 0) ?? "";
  // The full stop goes before and after unwrapping: it may sit outside or inside the quotes.
  const unmarked = line.replace(/^(?:#{1,6}\s+|[-*•]\s+)/u, "");
  const unemphasized = trimEnds(trimTrailing(unmarked, FULL_STOPS), "*_`");
  const unquoted = trimLeading(trimTrailing(unemphasized, isClosingQuote), isOpeningQuote);
  const bare = trimTrailing(unquoted, FULL_STOPS);
  const title = capTitle(bare);
  return title && !isPresentationTitleStub(title) ? title : undefined;
}

export function isPresentationTitleStub(title: string | undefined): boolean {
  if (!title) return false;
  return PRESENTATION_TITLE_STUBS.has(title.trim().toLowerCase());
}

/**
 * Prefer a durable user/rename title; repair stubs left over from the old
 * listSessions regex poison (or a rename that saved the poisoned label).
 */
export function resolvePersistedSessionTitle(args: {
  existingTitle?: string;
  messages: Array<{ role: string; text?: string }>;
}): string | undefined {
  const existing = args.existingTitle?.trim();
  if (existing && !isPresentationTitleStub(existing)) return existing.slice(0, 80);
  const text = firstUserText(args.messages);
  if (!text) return existing && !isPresentationTitleStub(existing) ? existing : undefined;
  return deriveSessionTitle(text) ?? existing;
}
