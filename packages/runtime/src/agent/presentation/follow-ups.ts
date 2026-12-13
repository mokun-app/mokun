/**
 * Follow-up chips (`suggest_followups`). The model declares the prompts the
 * user might send next; the runtime owns the one normalizer, so clients only
 * draw the chips and send the text of the one that was clicked. The list lives
 * on the tool row's presentation — never in model history.
 */

import { looseList, oneLine } from "./loose-list.js";

export interface FollowUpsPresentation {
  /** 1–4 short prompts, one line each, in the user's language. */
  suggestions: string[];
}

/** @provenance design */
export const FOLLOW_UPS_MAX = 4;
/** Characters of one chip prompt (the tool card asks for about 60).
 * @provenance cap */
const SUGGESTION_MAX = 120;

/** A leading list marker the model put in front of a prompt (`- `, `• `, `2. `, `3) `). */
const LIST_MARKER = /^(?:[-*•–]|\d{1,2}[.)])\s+/u;

function suggestionText(value: unknown): string {
  if (typeof value !== "string") return "";
  return oneLine(value.trim().replace(LIST_MARKER, ""), SUGGESTION_MAX);
}

/** Prompts from an array, a JSON-stringified array or one-per-line text: trimmed, deduplicated (case-insensitive), capped. */
export function normalizeFollowUps(value: unknown): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of looseList(value, "follow-ups.normalize")) {
    const text = suggestionText(item);
    const key = text.toLowerCase();
    if (text === "" || seen.has(key)) continue;
    seen.add(key);
    out.push(text);
    if (out.length === FOLLOW_UPS_MAX) break;
  }
  return out;
}

/** Undefined when the call carries no usable suggestion. */
export function followUpsFromArgs(
  args: Record<string, unknown>
): FollowUpsPresentation | undefined {
  const suggestions = normalizeFollowUps(args.suggestions);
  return suggestions.length > 0 ? { suggestions } : undefined;
}

/** Presentation fields `suggest_followups` adds to its step (empty for every other tool). */
export function followUpsToolPresentationFields(
  toolName: string,
  args: Record<string, unknown>
): { followUps?: FollowUpsPresentation } {
  if (toolName !== "suggest_followups") return {};
  const followUps = followUpsFromArgs(args);
  return followUps ? { followUps } : {};
}
