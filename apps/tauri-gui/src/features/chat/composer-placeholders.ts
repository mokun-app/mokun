/**
 * Composer placeholder pool — mirrors Swift `ChatInputViewModel.whimsicalPlaceholders`.
 * Surface mode + the runtime's `submitTopic` pick the pool (never the user's
 * words); callers pick a random element.
 */

import type { SubmitTopic } from "../../domain/submit-topic.js";
import { uiText } from "../../i18n/ui-text.js";

export type ComposerSurface = "code" | "chat";

const CODE_BASE: readonly string[] = [
  uiText("chat.placeholders.code.sharpFix"),
  uiText("chat.placeholders.code.weirdBit"),
  uiText("chat.placeholders.code.smoother"),
  uiText("chat.placeholders.code.hunch"),
  uiText("chat.placeholders.code.carefulPass"),
  uiText("chat.placeholders.code.messyPart"),
  // Design flavor: no language-free signal says "design", so these ride the code pool.
  uiText("chat.placeholders.design.polished"),
  uiText("chat.placeholders.design.awkward"),
  uiText("chat.placeholders.design.calmer"),
  uiText("chat.placeholders.design.feelsOff")
];

const CHAT_BASE: readonly string[] = [
  uiText("chat.placeholders.chat.askAnything"),
  uiText("chat.placeholders.chat.halfFormed"),
  uiText("chat.placeholders.chat.circling"),
  uiText("chat.placeholders.chat.plainWords"),
  uiText("chat.placeholders.chat.usefulVersion"),
  uiText("chat.placeholders.chat.messyIdea"),
  uiText("chat.placeholders.chat.makeSense"),
  uiText("chat.placeholders.chat.untangling")
];

/** Static fallback when the whimsical pool is empty (Swift `placeholder(for:)`). */
export function composerFallbackPlaceholder(surface: ComposerSurface): string {
  return surface === "code"
    ? uiText("chat.placeholders.codeFallback")
    : uiText("chat.placeholders.chat.askAnything");
}

/** Pool for the surface, themed by what the last submit was about (runtime `submitTopic`). */
export function whimsicalPlaceholderPool(
  surface: ComposerSurface,
  topic: SubmitTopic | null = null
): readonly string[] {
  const base = surface === "code" ? CODE_BASE : CHAT_BASE;
  if (topic === "research") {
    return [
      uiText("chat.placeholders.research.verifyNext"),
      uiText("chat.placeholders.research.sourced"),
      uiText("chat.placeholders.research.lookUp"),
      uiText("chat.placeholders.research.receipts"),
      ...base
    ];
  }
  if (topic === "bug") {
    return [
      uiText("chat.placeholders.bug.misbehave"),
      uiText("chat.placeholders.bug.symptom"),
      uiText("chat.placeholders.bug.failingPath"),
      uiText("chat.placeholders.bug.reliableFix"),
      ...base
    ];
  }
  return base;
}

/** Pick one whimsical placeholder (Swift `randomElement()`). */
export function pickWhimsicalPlaceholder(
  surface: ComposerSurface,
  topic: SubmitTopic | null = null,
  random: () => number = Math.random
): string {
  const pool = whimsicalPlaceholderPool(surface, topic);
  const index = Math.floor(random() * pool.length);
  return pool[index] ?? composerFallbackPlaceholder(surface);
}
