/**
 * "‹ Landing › Pricing": where a page sits in its design. The design's name
 * is the way out to the board — a zoom out while a page is over the board,
 * opening the board from the plain preview — and Esc does the same from the
 * page. The page's title is where you are.
 */

import type { JSX } from "react";
import { paletteFor, sizeStyle, type ThemeMode } from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";

export interface DesignBoardPathProps {
  mode: ThemeMode;
  design: string;
  page: string;
  onBack: () => void;
}

export function DesignBoardPath(props: DesignBoardPathProps): JSX.Element {
  const palette = paletteFor(props.mode);
  return (
    <nav
      aria-label={uiText("design.board.path.label")}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 6,
        minWidth: 0,
        padding: "4px 12px",
        ...sizeStyle("caption", "medium"),
        color: palette.inkMuted
      }}
    >
      <button
        type="button"
        title={uiText("design.board.path.back")}
        onClick={props.onBack}
        style={{
          background: "none",
          border: 0,
          padding: 0,
          font: "inherit",
          cursor: "default",
          display: "inline-flex",
          alignItems: "center",
          gap: 4,
          minWidth: 0,
          maxWidth: "50%",
          color: palette.accent
        }}
      >
        <span aria-hidden="true">‹</span>
        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {props.design}
        </span>
      </button>
      <span aria-hidden="true">›</span>
      <span
        aria-current="page"
        style={{
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
          color: palette.ink
        }}
      >
        {props.page}
      </span>
    </nav>
  );
}
