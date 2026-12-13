/**
 * The sample answer behind the style preview, as Markdown assembled from
 * catalog pieces (`personalization.preview.*`) so every language previews the
 * same answer in its own words and the chat's own renderer draws it. Pure: the
 * picks in, the text out. A pick the runtime has not reported yet falls back to
 * the middle option for display only. The one emoji of a voice (playful,
 * warm) rides on the opener and, for playful, the closer; neutral has none.
 */

import type { AnswerLength, AnswerTone } from "../../domain/personalization.js";
import { uiText } from "../../i18n/ui-text.js";

export interface PreviewPicks {
  length: AnswerLength | null;
  tone: AnswerTone | null;
  structure: boolean | null;
  emoji: boolean | null;
}

export function sampleAnswer(picks: PreviewPicks): string {
  const length = picks.length ?? "balanced";
  const tone = picks.tone ?? "neutral";
  const body =
    length === "thorough" && picks.structure === false
      ? uiText("personalization.preview.thoroughPlain")
      : uiText(`personalization.preview.${length}`);
  if (tone === "neutral") return body;
  const mark = picks.emoji === true ? ` ${uiText(`personalization.preview.emoji.${tone}`)}` : "";
  const opener = `${uiText(`personalization.preview.opener.${tone}`).trimEnd()}${mark} `;
  const closer =
    tone === "playful" && length !== "brief"
      ? `\n\n${uiText("personalization.preview.closer.playful")}${mark}`
      : "";
  return `${opener}${body}${closer}`;
}
