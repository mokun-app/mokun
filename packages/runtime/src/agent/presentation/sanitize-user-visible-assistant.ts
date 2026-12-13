/**
 * Presentation entry for the control-audience backstop: strip tagged control
 * injections (`<system-reminder>`, canaries, repair packets) from assistant
 * text before it reaches the GUI. It has no control corpus, so it never judges
 * text by what it says; quoted untagged control text is removed earlier, where
 * the corpus exists (`steering-echo-policy.ts` `removeEchoedSpans`).
 */

import { stripHarnessControlProse } from "../orchestrator/steering-echo-policy.js";
import { neutralizeRemoteMarkdownImages } from "./remote-image-exfil-guard.js";

/** True when the whole message is tagged control text (no user-facing text). */
export function isHarnessChromeOnlyAssistantText(text: string): boolean {
  const trimmed = text.trim();
  return Boolean(trimmed) && !stripHarnessControlProse(trimmed).trim();
}

/** Strip tagged control injections from assistant text / thinking destined for the GUI. */
export function sanitizeUserVisibleAssistantText(text: string): string {
  if (!text) return text;
  return neutralizeRemoteMarkdownImages(stripHarnessControlProse(text));
}
