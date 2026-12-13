/**
 * Previous / next buttons around "Slide 3 of 12" for a deck page: what the
 * page agent reports (`deck`) and the step the reader asks for (`deckGo`). The
 * presenter panel and the chat Canvas draw the same stepper.
 */

import type { JSX } from "react";
import type { DesignDeckPosition } from "../../domain/design-presenter.js";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import { paletteFor, type ThemeMode, sizeStyle } from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";

export function DesignSlideStepper(props: {
  mode: ThemeMode;
  deck: DesignDeckPosition | null;
  onGo: (direction: -1 | 1) => void;
}): JSX.Element {
  const { mode, deck } = props;
  const palette = paletteFor(mode);
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
      <ToolbarButton
        mode={mode}
        label={uiText("design.presenter.previous")}
        glyph="caret-left"
        disabled={deck === null || deck.index === 0}
        onClick={() => props.onGo(-1)}
      />
      <span
        role="status"
        style={{
          flex: 1,
          textAlign: "center",
          ...sizeStyle("label", "semibold"),
          color: palette.ink
        }}
      >
        {deck
          ? uiText("design.presenter.position", { current: deck.index + 1, total: deck.total })
          : "…"}
      </span>
      <ToolbarButton
        mode={mode}
        label={uiText("design.presenter.next")}
        glyph="caret-right"
        disabled={deck === null || deck.index + 1 >= deck.total}
        onClick={() => props.onGo(1)}
      />
    </div>
  );
}
