/**
 * The rows under a folder in the Design sidebar tree (Swift `DesignTreeRows`):
 * a design (cover thumbnail, name, output type, status), the open design's
 * chats (the session list's single 32 pt line: marks, title, status) and
 * "New chat". The open design wears the session list's selected-row fill and
 * stroke; a selected chat the fill alone.
 */

import { useState, type HTMLAttributes, type JSX, type KeyboardEvent } from "react";
import type { SessionRowStatus } from "../../application/session-activity.js";
import type { ChatProjectSummary, SessionSummary } from "../../application/session-store.js";
import type { DesignCoverView } from "../../domain/design-catalog.js";
import { projectColorHex } from "../../domain/project-appearance.js";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import {
  controlSizes,
  motion,
  paletteFor,
  radii,
  sidebarDerivedColors,
  withAlpha,
  type ThemeMode,
  iconSizes,
  roleStyle,
  sizeStyle,
  weights,
  selectedRowCardStyle
} from "../../ui/theme/tokens.js";
import { chatDisplayTitle } from "../../application/session-title.js";
import { PinMark, SessionStatusBadge, TitleMarks } from "../sessions/SessionListRow.js";
import type { DesignRunMark } from "./design-run-marks.js";
import { sessionRowTooltip } from "../sessions/session-date-label.js";
import { NAV_ROW } from "../sessions/SidebarNavRow.js";
import { TREE } from "./design-tree-metrics.js";

/** The keys every tree row answers: Shift+F10 / Menu opens its menu below it, F2 renames. */
export function rowKeys(actions: {
  menu: (x: number, y: number) => void;
  rename?: (() => void) | undefined;
  remove?: (() => void) | undefined;
}): (event: KeyboardEvent<HTMLElement>) => void {
  return (event) => {
    if (event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey)) {
      const rect = event.currentTarget.getBoundingClientRect();
      actions.menu(rect.left + 12, rect.bottom - 4);
    } else if (event.key === "F2" && actions.rename) actions.rename();
    else if (event.key === "Delete" && actions.remove) actions.remove();
    else return;
    event.preventDefault();
    event.stopPropagation();
  };
}

/** The 28 x 20 picture before a design's name: the runtime's cover, else a tint of the design's color with its type's glyph. */
export function DesignTreeCover(props: {
  mode: ThemeMode;
  cover: DesignCoverView | null | undefined;
  typeIcon: string;
  colorId: string | undefined;
}): JSX.Element {
  const { mode } = props;
  const palette = paletteFor(mode);
  const color = projectColorHex(props.colorId, mode);
  return (
    <span
      aria-hidden="true"
      style={{
        width: TREE.coverWidth,
        height: TREE.coverHeight,
        flexShrink: 0,
        position: "relative",
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        overflow: "hidden",
        borderRadius: radii.badge,
        boxShadow: `inset 0 0 0 1px ${withAlpha(palette.borderSoft, 0.9)}`,
        background: props.cover
          ? undefined
          : `linear-gradient(135deg, ${withAlpha(color, 0.24)}, ${withAlpha(color, 0.1)})`,
        color
      }}
    >
      {props.cover ? (
        <img
          src={props.cover.imageUrl}
          alt=""
          draggable={false}
          style={{ width: "100%", height: "100%", objectFit: "cover" }}
        />
      ) : (
        <PhosphorGlyph id={props.typeIcon} size={iconSizes.tiny} />
      )}
    </span>
  );
}

export interface DesignTreeDesignRowProps {
  mode: ThemeMode;
  project: ChatProjectSummary;
  caption: string;
  typeIcon: string;
  /** The folder's color for a design with none of its own. */
  fallbackColor: string | undefined;
  cover: DesignCoverView | null | undefined;
  /** The design that is open now. */
  selected: boolean;
  /** Space before the cover: a nested design sits inside its folder's guide, a loose one lines up with the folder badges. */
  leading: number;
  /** Rolled up from the design's chats, "done" for an unseen result; null when idle or unknown. */
  status: DesignRunMark;
  dragging: boolean;
  /** Drag source handlers (`use-design-tree-drag.ts`). */
  drag: HTMLAttributes<HTMLElement>;
  onOpen: () => void;
  onMenu: (x: number, y: number) => void;
  onRename: () => void;
}

export function DesignTreeDesignRow(props: DesignTreeDesignRowProps): JSX.Element {
  const { mode, project, selected } = props;
  const palette = paletteFor(mode);
  const derived = sidebarDerivedColors(palette);
  const [revealed, setRevealed] = useState(false);
  const label = props.caption ? `${project.name}, ${props.caption}` : project.name;
  return (
    <div
      style={{ position: "relative", opacity: props.dragging ? 0.5 : 1 }}
      onMouseEnter={() => setRevealed(true)}
      onMouseLeave={() => setRevealed(false)}
      onFocus={() => setRevealed(true)}
      onBlur={() => setRevealed(false)}
    >
      <button
        type="button"
        className={selected ? undefined : "cx-hover-row"}
        aria-label={label}
        aria-current={selected ? "page" : undefined}
        aria-haspopup="menu"
        aria-keyshortcuts="Shift+F10 F2"
        title={uiText("designFolders.sidebar.openDesign")}
        onClick={props.onOpen}
        onContextMenu={(event) => {
          event.preventDefault();
          props.onMenu(event.clientX, event.clientY);
        }}
        onKeyDown={rowKeys({ menu: props.onMenu, rename: props.onRename })}
        data-tree-row=""
        {...props.drag}
        style={{
          width: "100%",
          display: "flex",
          alignItems: "center",
          gap: TREE.columnGap,
          height: TREE.designRowHeight,
          padding: `0 ${TREE.designPadding}px 0 ${props.leading}px`,
          borderRadius: radii.control,
          textAlign: "start",
          ...selectedRowCardStyle(derived, selected),
          transition: `background ${motion.quick}, box-shadow ${motion.quick}`
        }}
      >
        <DesignTreeCover
          mode={mode}
          cover={props.cover}
          typeIcon={props.typeIcon}
          colorId={project.color ?? props.fallbackColor}
        />
        <span
          style={{
            minWidth: 0,
            flex: 1,
            display: "grid",
            gridTemplateColumns: "minmax(0, 1fr)",
            gap: 1
          }}
        >
          <span
            style={{
              ...sizeStyle("bodySmall"),
              fontWeight: selected ? weights.semibold : weights.regular,
              color: palette.ink,
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis"
            }}
          >
            {project.name}
          </span>
          {props.caption ? (
            <span
              style={{
                ...sizeStyle("caption"),
                color: palette.inkMuted,
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis"
              }}
            >
              {props.caption}
            </span>
          ) : null}
        </span>
        {props.status && !(props.status === "done" && selected) && !revealed ? (
          <SessionStatusBadge mode={mode} status={props.status} />
        ) : null}
        {revealed ? (
          <span style={{ width: controlSizes.miniIcon, flexShrink: 0 }} aria-hidden />
        ) : null}
      </button>
      {revealed ? (
        <ToolbarButton
          mode={mode}
          label={uiText("design.common.itemActions", { name: project.name })}
          glyph="dots-three"
          size={controlSizes.miniIcon}
          tabIndex={-1}
          onClick={(event) => {
            const box = event.currentTarget.getBoundingClientRect();
            props.onMenu(box.left, box.bottom + 4);
          }}
          style={{
            position: "absolute",
            top: "50%",
            insetInlineEnd: TREE.designPadding - 2,
            transform: "translateY(-50%)"
          }}
        />
      ) : null}
    </div>
  );
}

export interface DesignTreeChatRowProps {
  mode: ThemeMode;
  session: SessionSummary;
  selected: boolean;
  status: SessionRowStatus | null;
  renaming: boolean;
  renameValue: string;
  onRenameValue: (value: string) => void;
  onCommitRename: () => void;
  onCancelRename: () => void;
  onOpen: () => void;
  onMenu: (x: number, y: number) => void;
  onStartRename: () => void;
  onRequestDelete: () => void;
}

/** A chat of the open design: one compact line, title and trailing pin. */
export function DesignTreeChatRow(props: DesignTreeChatRowProps): JSX.Element {
  const { mode, session, selected } = props;
  const palette = paletteFor(mode);
  const derived = sidebarDerivedColors(palette);
  const title = chatDisplayTitle(session.title);
  if (props.renaming) {
    return (
      <input
        aria-label={uiText("sessions.row.titleLabel")}
        placeholder={uiText("sessions.row.renamePlaceholder")}
        value={props.renameValue}
        autoFocus
        onFocus={(event) => event.currentTarget.select()}
        onChange={(event) => props.onRenameValue(event.target.value)}
        onBlur={props.onCommitRename}
        onKeyDown={(event) => {
          if (event.key === "Enter") props.onCommitRename();
          if (event.key === "Escape") props.onCancelRename();
        }}
        style={{
          height: TREE.chatRowHeight,
          boxSizing: "border-box",
          borderRadius: radii.row,
          border: `1px solid ${derived.renameStroke}`,
          background: derived.renameFill,
          color: palette.ink,
          padding: `0 ${TREE.chatPadding}px`,
          ...sizeStyle("bodySmall"),
          fontFamily: "inherit"
        }}
      />
    );
  }
  return (
    <button
      type="button"
      className={selected ? undefined : "cx-hover-row"}
      aria-label={title}
      aria-current={selected ? "true" : undefined}
      aria-haspopup="menu"
      aria-keyshortcuts="Shift+F10 F2 Delete"
      title={sessionRowTooltip(title, session.updatedAt)}
      onClick={props.onOpen}
      onContextMenu={(event) => {
        event.preventDefault();
        props.onMenu(event.clientX, event.clientY);
      }}
      onKeyDown={rowKeys({
        menu: props.onMenu,
        rename: props.onStartRename,
        remove: props.onRequestDelete
      })}
      data-tree-row=""
      style={{
        width: "100%",
        display: "flex",
        alignItems: "center",
        gap: 8,
        height: TREE.chatRowHeight,
        padding: `0 ${TREE.chatPadding}px`,
        borderRadius: NAV_ROW.radius,
        textAlign: "start",
        ...selectedRowCardStyle(derived, selected),
        transition: `background ${motion.quick}, box-shadow ${motion.quick}`
      }}
    >
      <span
        className="cx-chat-title"
        style={{
          flex: 1,
          minWidth: 0,
          ...roleStyle("bodySmall", "inherit"),
          fontWeight: selected ? weights.semibold : weights.regular,
          color: selected ? palette.ink : undefined,
          whiteSpace: "nowrap",
          overflow: "hidden",
          textOverflow: "ellipsis"
        }}
      >
        <TitleMarks mode={mode} session={session} />
        {title}
      </span>
      {session.pinnedAt !== undefined ? <PinMark mode={mode} /> : null}
      {props.status ? <SessionStatusBadge mode={mode} status={props.status} /> : null}
    </button>
  );
}

/** "New chat" as the last row of the open design's chats. */
export function DesignTreeNewChatRow(props: { mode: ThemeMode; onClick: () => void }): JSX.Element {
  const palette = paletteFor(props.mode);
  return (
    <button
      type="button"
      className="cx-hover-row"
      aria-label={uiText("design.chatHeader.newChat")}
      onClick={props.onClick}
      data-tree-row=""
      style={{
        width: "100%",
        display: "flex",
        alignItems: "center",
        gap: 6,
        height: TREE.chatRowHeight,
        padding: `0 ${TREE.chatPadding}px`,
        borderRadius: radii.row,
        textAlign: "start",
        color: palette.inkMuted,
        ...sizeStyle("bodySmall", "regular")
      }}
    >
      <PhosphorGlyph id="plus" size={iconSizes.tiny} />
      {uiText("design.chatHeader.newChat")}
    </button>
  );
}
