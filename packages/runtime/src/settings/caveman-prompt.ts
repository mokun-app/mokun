/** The terse-answer levels and the prompt block each one appends. */

import type { CavemanLevel } from "./app-settings.js";

/**
 * Caveman levels compress only conversational prose. The shared scope keeps
 * what must stay exact or readable out of the compression (code and tool-written
 * content untouched, plain sentences where a fragment could hurt) and is
 * language-neutral because replies follow the user's language.
 */
export const CAVEMAN_RULES: Record<CavemanLevel, string> = {
  off: "",
  lite: "Lite: professional but tight. Keep full sentences; drop filler words, hedging and pleasantries.",
  full: "Full: terse, like a smart caveman. Drop articles, filler and pleasantries; fragments are fine; prefer short synonyms.",
  ultra:
    "Ultra: telegraph style. Drop articles and conjunctions, abbreviate common technical words in prose (DB, auth, config, req/res, fn, impl), use → for cause and effect, one word when one word is enough."
};

const CAVEMAN_SCOPE = [
  "Compress only your conversational prose, in whatever language you are replying in: drop that language's equivalents of articles and filler.",
  "Never compress: code, commands, paths, identifiers and quoted error text (keep them exact); file, document and artifact contents you write; commit messages and PR descriptions; any summary, extraction or fixed output format the app requests.",
  "Use clear full sentences for security warnings, before destructive or irreversible actions, for multi-step instructions where fragments could be misread, and when the user seems confused."
].join("\n");

export function getCavemanSystemPrompt(level: CavemanLevel): string {
  if (level === "off") return "";
  return `RESPONSE STYLE — ${CAVEMAN_RULES[level]}\n${CAVEMAN_SCOPE}`;
}
