/**
 * A design folder (UI: "Project") in the sidebar tree: caret, badge in the
 * folder's color, name and the quiet pin of a pinned folder (no design count).
 * Hover or focus shows "New design here" and the actions menu (Swift `DesignFolderRow`).
 */

import { useState, type HTMLAttributes, type JSX } from "react";
import type { DesignFolderView } from "../../domain/design-folder.js";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import {
  controlSizes,
  motion,
  paletteFor,
  radii,
  withAlpha,
  type ThemeMode,
  iconSizes,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { ProjectBadge } from "../projects/ProjectBadge.js";
import { TREE } from "./design-tree-metrics.js";
import { rowKeys } from "./DesignTreeRows.js";
import type { DesignRunMark } from "./design-run-marks.js";
import { PinMark, SessionStatusBadge } from "../sessions/SessionListRow.js";

export interface DesignFolderRowProps {
  mode: ThemeMode;
  folder: DesignFolderView;
  designCount: number;
  expanded: boolean;
  /** A dragged design is over this row. */
  dropActive: boolean;
  /** What the designs hidden in a closed folder are doing. */
  mark: DesignRunMark;
  /** Drop target handlers (`use-design-tree-drag.ts`). */
  drop: HTMLAttributes<HTMLElement>;
  onToggle: () => void;
  onNewDesign: () => void;
  onMenu: (x: number, y: number) => void;
  onRename: () => void;
}

export function DesignFolderRow(props: DesignFolderRowProps): JSX.Element {
  const { mode, folder, expanded } = props;
  const palette = paletteFor(mode);
  const [revealed, setRevealed] = useState(false);
  const count = uiText("designFolders.count.designs", { count: props.designCount });
  return (
    <div
      style={{ position: "relative" }}
      onMouseEnter={() => setRevealed(true)}
      onMouseLeave={() => setRevealed(false)}
      onFocus={() => setRevealed(true)}
      onBlur={() => setRevealed(false)}
      {...props.drop}
    >
      <button
        type="button"
        className="cx-hover-row"
        aria-expanded={expanded}
        aria-haspopup="menu"
        aria-keyshortcuts="Shift+F10 F2"
        aria-label={`${folder.name}, ${count}`}
        title={
          expanded
            ? uiText("designFolders.sidebar.collapse")
            : uiText("designFolders.sidebar.expand")
        }
        onClick={props.onToggle}
        onContextMenu={(event) => {
          event.preventDefault();
          props.onMenu(event.clientX, event.clientY);
        }}
        onKeyDown={rowKeys({ menu: props.onMenu, rename: props.onRename })}
        data-tree-row=""
        data-folder-id={folder.id}
        style={{
          width: "100%",
          display: "flex",
          alignItems: "center",
          height: TREE.folderRowHeight,
          padding: `0 6px 0 ${TREE.rowPadding}px`,
          borderRadius: radii.row,
          textAlign: "start",
          background: props.dropActive ? withAlpha(palette.accent, 0.14) : undefined,
          boxShadow: props.dropActive ? `inset 0 0 0 1.5px ${palette.accentFill}` : "none",
          transition: `background ${motion.quick}, box-shadow ${motion.quick}`
        }}
      >
        <span
          aria-hidden="true"
          style={{
            width: TREE.chevronColumn,
            height: TREE.folderRowHeight,
            flexShrink: 0,
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            color: palette.inkMuted,
            transform: expanded ? "rotate(90deg)" : "none",
            transition: `transform ${motion.quick}`
          }}
        >
          <PhosphorGlyph id="caret-right" size={iconSizes.tiny} />
        </span>
        <ProjectBadge
          mode={mode}
          iconId={folder.icon}
          colorId={folder.color}
          size={TREE.badgeSize}
          glyphSize={iconSizes.tiny}
        />
        <span
          style={{
            marginInlineStart: TREE.columnGap,
            minWidth: 0,
            ...sizeStyle("bodySmall", "regular"),
            color: palette.ink,
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis"
          }}
        >
          {folder.name}
        </span>
        <span style={{ flex: 1, minWidth: 6 }} />
        {revealed ? (
          <span style={{ width: controlSizes.miniIcon * 2, flexShrink: 0 }} aria-hidden="true" />
        ) : (
          <FolderMark mode={mode} mark={props.mark} pinned={folder.pinned} />
        )}
      </button>
      {revealed ? (
        <FolderActions
          mode={mode}
          folder={folder}
          onNewDesign={props.onNewDesign}
          onMenu={props.onMenu}
        />
      ) : null}
    </div>
  );
}

/** What the row's end says at rest: what its hidden designs are doing, else the pin. */
function FolderMark(props: { mode: ThemeMode; mark: DesignRunMark; pinned: boolean | undefined }) {
  if (props.mark) return <SessionStatusBadge mode={props.mode} status={props.mark} />;
  if (!props.pinned) return null;
  return <PinMark mode={props.mode} label={uiText("designFolders.sidebar.pinned")} />;
}

/** "New design here" and the actions menu, in the count's place while the row is hovered or focused. */
function FolderActions(props: {
  mode: ThemeMode;
  folder: DesignFolderView;
  onNewDesign: () => void;
  onMenu: (x: number, y: number) => void;
}): JSX.Element {
  const { mode, folder } = props;
  return (
    <span
      style={{
        position: "absolute",
        top: "50%",
        insetInlineEnd: 6,
        transform: "translateY(-50%)",
        display: "inline-flex"
      }}
    >
      <ToolbarButton
        mode={mode}
        label={uiText("designFolders.sidebar.newDesignIn", { name: folder.name })}
        glyph="plus"
        size={controlSizes.miniIcon}
        onClick={props.onNewDesign}
      />
      <ToolbarButton
        mode={mode}
        label={uiText("design.common.itemActions", { name: folder.name })}
        glyph="dots-three"
        size={controlSizes.miniIcon}
        onClick={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          props.onMenu(box.left, box.bottom + 4);
        }}
      />
    </span>
  );
}
