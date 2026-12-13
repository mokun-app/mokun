/**
 * The live sample: one question and the answer the current picks produce
 * (`answer-preview.ts`), drawn like the chat's own bubbles.
 */

import type { JSX } from "react";
import {
  fontStacks,
  paletteFor,
  radii,
  typeScale,
  withAlpha,
  type ThemeMode,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { MarkdownRenderer } from "../chat/MarkdownRenderer.js";
import { sampleAnswer, type PreviewPicks } from "./answer-preview.js";
import { ANSWER_LANGUAGE_AUTO } from "../../domain/personalization.js";
import { uiText } from "../../i18n/ui-text.js";
import { answerLanguageOptions } from "./answer-languages.js";

function languageNote(language: string): string {
  if (language === ANSWER_LANGUAGE_AUTO) return uiText("personalization.preview.languageAuto");
  const name = answerLanguageOptions(language).find((option) => option.value === language)?.label;
  return uiText("personalization.preview.languageNamed", { language: name ?? language });
}

export function AnswerPreview({
  mode,
  picks,
  language
}: {
  mode: ThemeMode;
  picks: PreviewPicks;
  /** The stored answer language (a tag, or `ANSWER_LANGUAGE_AUTO`); absent: no note under the sample. */
  language?: string | undefined;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <section
      aria-label={uiText("personalization.preview.label")}
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 12,
        minWidth: 0,
        padding: 16,
        borderRadius: radii.card,
        background: palette.panelBackground,
        boxShadow: `inset 0 0 0 1px ${palette.borderSoft}`
      }}
    >
      <span style={{ ...sizeStyle("caption", "semibold"), color: palette.inkSecondary }}>
        {uiText("personalization.preview.label")}
      </span>
      <div
        style={{
          alignSelf: "flex-end",
          maxWidth: "88%",
          padding: "12px 16px",
          borderRadius: radii.bubble,
          fontFamily: fontStacks.proseText,
          fontSize: typeScale.chatBase,
          background: palette.windowBackground,
          boxShadow: `inset 0 0 0 1px ${withAlpha(palette.borderSoft, 0.9)}`,
          color: palette.ink
        }}
      >
        {uiText("personalization.preview.question")}
      </div>
      <div aria-live="polite">
        <MarkdownRenderer mode={mode} text={sampleAnswer(picks)} fontSize={typeScale.chatBase} />
      </div>
      {language === undefined ? null : (
        <span style={{ ...sizeStyle("caption"), color: palette.inkMuted }}>
          {languageNote(language)}
        </span>
      )}
    </section>
  );
}
