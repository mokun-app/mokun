import type { JSX } from "react";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { paletteFor, type ThemeMode } from "../../ui/theme/tokens.js";
import { footerIconSize } from "./markdown-prose-metrics.js";
import { MarkdownRenderer } from "./MarkdownRenderer.js";

/**
 * Thoughts carried by a tool row (Swift `TurnCarriedThoughts`): drawn as a thought, with the
 * standalone thought row's glyph and label as one header, then the markdown in the chrome face
 * and rail ink, one caption step under the row text, above the row's own body.
 */
export function RowThoughts({
  mode,
  text,
  uiSize
}: {
  mode: ThemeMode;
  text: string;
  uiSize: number;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <div data-role="row-thoughts" style={{ minWidth: 0, marginBottom: 2 }}>
      <div
        data-role="row-thoughts-header"
        style={{
          display: "flex",
          alignItems: "center",
          gap: 6,
          fontSize: uiSize,
          color: palette.railInk
        }}
      >
        <span aria-hidden="true" style={{ display: "inline-flex", flexShrink: 0 }}>
          <PhosphorGlyph id="brain" size={footerIconSize(uiSize)} />
        </span>
        <span>{uiText("chat.thinking.thought")}</span>
      </div>
      <div style={{ paddingInlineStart: footerIconSize(uiSize) + 6 }}>
        <MarkdownRenderer
          mode={mode}
          text={text}
          fontSize={Math.max(11, uiSize - 1)}
          chrome="rail"
        />
      </div>
    </div>
  );
}
