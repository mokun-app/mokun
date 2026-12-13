/**
 * The runs of one automation as one row of a project home's chat list: the bolt, "<automation> · N
 * runs", the mark of the run that most needs the person and when the newest ran.
 * Clicking unfolds the runs under it, indented, and again folds them.
 */

import type { JSX, ReactNode } from "react";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { iconSizes, paletteFor, sizeStyle, type ThemeMode } from "../../ui/theme/tokens.js";
import type { FoldMark } from "../sessions/automation-fold.js";
import { SessionStatusBadge } from "../sessions/SessionListRow.js";
import { homeRowDate } from "./project-home-date.js";
import { HomeRowText, homeRowStyle } from "./ProjectChatRow.js";

export function ProjectFoldRow(props: {
  mode: ThemeMode;
  name: string;
  count: number;
  updatedAt: number;
  open: boolean;
  mark: FoldMark;
  onToggle: () => void;
  /** The unfolded runs. */
  children: ReactNode;
}): JSX.Element {
  const { mode } = props;
  const palette = paletteFor(mode);
  const title = uiText("chatTree.automationRuns", { name: props.name, n: props.count });
  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", paddingInlineEnd: 4 }}>
        <button
          type="button"
          className="cx-hover-row"
          aria-expanded={props.open}
          aria-label={title}
          title={props.open ? uiText("chatTree.foldRuns") : uiText("chatTree.showRuns")}
          onClick={props.onToggle}
          style={homeRowStyle(mode)}
        >
          <span style={{ color: palette.accent, display: "inline-flex" }}>
            <PhosphorGlyph id="lightning" size={iconSizes.control} />
          </span>
          <HomeRowText mode={mode} title={title} />
          {props.mark ? <SessionStatusBadge mode={mode} status={props.mark} /> : null}
          <span
            style={{
              ...sizeStyle("caption"),
              color: palette.inkMuted,
              minWidth: 44,
              fontVariantNumeric: "tabular-nums",
              textAlign: "end",
              whiteSpace: "nowrap"
            }}
          >
            {homeRowDate(props.updatedAt)}
          </span>
          {/* Where a chat row has its menu: the dates of both line up. */}
          <span
            style={{
              width: 24,
              marginInlineStart: -12,
              color: palette.inkMuted,
              display: "inline-flex",
              justifyContent: "center",
              transform: props.open ? "rotate(90deg)" : undefined
            }}
          >
            <PhosphorGlyph id="caret-right" size={iconSizes.chevron} />
          </span>
        </button>
      </div>
      {props.open ? <div style={{ paddingInlineStart: 24 }}>{props.children}</div> : null}
    </div>
  );
}
