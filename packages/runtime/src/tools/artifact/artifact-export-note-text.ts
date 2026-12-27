/**
 * The export note as sentences: what `X-Mokun-Export-Note` states in pairs, as
 * catalog phrases (`export_note.*`) in the order a person reads them. The route
 * renders them in the request's language, joined by " · ".
 */

import { joinedPhrase, phrase } from "../../display-catalog/render-phrase.js";
import type { DisplayPhrase } from "../../contracts/presentation-types.js";
import type { TemplateNote } from "./artifact-export.js";

/** Why a video is silent although its page has sound. */
export type SoundSkipReason = "opus" | "encoder" | "failed";

export interface DeckNoteFacts {
  pictureSlides: readonly number[];
  missingFonts: readonly string[];
  chartFallbacks?: ReadonlyArray<{ slide: number }>;
  tableFallbacks?: ReadonlyArray<{ slide: number }>;
  template?: TemplateNote | undefined;
}

function slideList(slides: readonly number[]): DisplayPhrase {
  const [first, ...rest] = slides.map((number) => phrase("export_note.slide", { number }));
  return joinedPhrase("export_note.list", [first!, ...rest]);
}

/** The slides of the fallbacks, each once, in order. */
function fallbackSlides(fallbacks: ReadonlyArray<{ slide: number }> = []): number[] {
  return [...new Set(fallbacks.map(({ slide }) => slide))].sort((a, b) => a - b);
}

function templateLines(template: TemplateNote): DisplayPhrase[] {
  return [
    phrase("export_note.template", { name: template.name }),
    ...(template.layoutFallbacks.length > 0
      ? [phrase("export_note.template_layout", { slides: slideList(template.layoutFallbacks) })]
      : []),
    ...(template.letterboxed ? [phrase("export_note.letterboxed", { ratio: template.ratio })] : [])
  ];
}

/** The line of a PowerPoint export; empty when there is nothing to report. */
export function deckNotePhrases({
  pictureSlides,
  missingFonts,
  chartFallbacks,
  tableFallbacks,
  template
}: DeckNoteFacts): DisplayPhrase[] {
  const charts = fallbackSlides(chartFallbacks);
  const tables = fallbackSlides(tableFallbacks);
  return [
    ...(template ? templateLines(template) : []),
    ...(pictureSlides.length > 0
      ? [phrase("export_note.pictures", { slides: slideList(pictureSlides) })]
      : []),
    ...(charts.length > 0 ? [phrase("export_note.charts", { slides: slideList(charts) })] : []),
    ...(tables.length > 0 ? [phrase("export_note.tables", { slides: slideList(tables) })] : []),
    ...(missingFonts.length > 0
      ? [phrase("export_note.fonts", { fonts: missingFonts.join(", ") })]
      : [])
  ];
}

/** The line of a video that lost its sound; the last reason reported counts. */
export function soundNotePhrases(reasons: readonly SoundSkipReason[]): DisplayPhrase[] {
  const reason = reasons.at(-1);
  return reason ? [phrase(`export_note.sound_${reason}`)] : [];
}
