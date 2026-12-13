/**
 * The runs of one automation as one row of the Chat tree: the bolt, "<automation> · N runs" and the
 * mark of the run that most needs the person. Clicking unfolds the runs in place and again folds them
 * (Swift `ChatAutomationFoldRow`).
 */

import type { JSX } from "react";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import {
  iconSizes,
  paletteFor,
  roleStyle,
  sidebarMetrics,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import type { FoldMark } from "./automation-fold.js";
import { SessionStatusBadge } from "./SessionListRow.js";
import { CHAT_ROW_INSET, NAV_ROW } from "./SidebarNavRow.js";

export function ChatAutomationFoldRow(props: {
  mode: ThemeMode;
  name: string;
  count: number;
  open: boolean;
  /** The open chat is one of the runs: the fold stays open and does not respond. */
  pinnedOpen: boolean;
  mark: FoldMark;
  onToggle: () => void;
}): JSX.Element {
  const palette = paletteFor(props.mode);
  const title = uiText("chatTree.automationRuns", { name: props.name, n: props.count });
  return (
    <button
      type="button"
      className="cx-hover-row"
      aria-expanded={props.open}
      aria-label={title}
      title={props.open ? uiText("chatTree.foldRuns") : uiText("chatTree.showRuns")}
      onClick={() => {
        if (!props.pinnedOpen) props.onToggle();
      }}
      style={{
        width: "100%",
        display: "flex",
        alignItems: "center",
        gap: 6,
        height: sidebarMetrics.rowHeight,
        padding: `0 ${NAV_ROW.insetX}px 0 ${CHAT_ROW_INSET}`,
        borderRadius: NAV_ROW.radius,
        textAlign: "start"
      }}
    >
      <span
        className="cx-chat-title"
        style={{
          flex: 1,
          minWidth: 0,
          ...roleStyle("body", "inherit"),
          whiteSpace: "nowrap",
          overflow: "hidden",
          textOverflow: "ellipsis"
        }}
      >
        <span aria-hidden="true" style={{ marginInlineEnd: 6 }}>
          <PhosphorGlyph id="lightning" size={iconSizes.tiny} />
        </span>
        {title}
      </span>
      {props.mark ? <SessionStatusBadge mode={props.mode} status={props.mark} /> : null}
      <span
        style={{
          color: palette.inkMuted,
          display: "inline-flex",
          transform: props.open ? "rotate(90deg)" : undefined
        }}
      >
        <PhosphorGlyph id="caret-right" size={iconSizes.chevron} />
      </span>
    </button>
  );
}
