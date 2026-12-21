/**
 * The live sample: one question and the answer the current picks produce
 * (`answer-preview.ts`), drawn like the chat's own bubbles. It shows how an
 * answer is shaped, not how large chat text is (Appearance previews that): one
 * step above the row text, so it reads beside the rows instead of towering over them.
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
import { uiText } from "../../i18n/ui-text.js";

const PROSE_SIZE = typeScale.sectionTitle;

export function AnswerPreview({
  mode,
  picks,
  framed = true
}: {
  mode: ThemeMode;
  picks: PreviewPicks;
  /** False when the caller draws the card around it (a scrolling card keeps its edge in view). */
  framed?: boolean;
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
        ...(framed
          ? {
              borderRadius: radii.card,
              background: palette.panelBackground,
              boxShadow: `inset 0 0 0 1px ${palette.borderSoft}`
            }
          : {})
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
          fontSize: PROSE_SIZE,
          background: palette.windowBackground,
          boxShadow: `inset 0 0 0 1px ${withAlpha(palette.borderSoft, 0.9)}`,
          color: palette.ink
        }}
      >
        {uiText("personalization.preview.question")}
      </div>
      <div aria-live="polite">
        <MarkdownRenderer mode={mode} text={sampleAnswer(picks)} fontSize={PROSE_SIZE} />
      </div>
    </section>
  );
}
