/**
 * One chat project of the Chat sidebar (Swift `ChatProjectRow`): chevron,
 * badge, name and — trailing — the quiet pin of a pinned project and the dot of
 * a chat that needs you (never a chat count). Hover or focus
 * swaps that for "New chat in <name>" and the actions menu. The chevron folds
 * the project's chats; its name opens the project's home (the row of the open
 * home is the selected one); a dragged chat dropped on it moves into the project.
 */

import { useState, type HTMLAttributes, type JSX, type KeyboardEvent } from "react";
import type { ChatProjectSummary } from "../../application/session-store.js";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import {
  controlSizes,
  iconSizes,
  motion,
  paletteFor,
  radii,
  sidebarDerivedColors,
  selectedRowCardStyle,
  sizeStyle,
  withAlpha,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import { ProjectBadge } from "../projects/ProjectBadge.js";
import type { ChatProjectAttention } from "./chat-project-tree.js";
import { PinMark, SessionStatusBadge } from "./SessionListRow.js";
import { NAV_ROW } from "./SidebarNavRow.js";

/**
 * Swift `ProjectTreeMetrics`: leading inset (the chevron sits on the navigation glyphs' edge),
 * chevron column, badge, and the gap after the chevron and after the badge.
 */
export const CHAT_TREE = {
  chevronColumn: 14,
  badgeSize: 22,
  rowPadding: NAV_ROW.insetX,
  columnGap: 6,
  badgeGap: 6
} as const;

export interface ChatProjectRowProps {
  mode: ThemeMode;
  project: ChatProjectSummary;
  chatCount: number;
  attention: ChatProjectAttention;
  expanded: boolean;
  /** The project's home is open. */
  selected: boolean;
  /** A dragged chat is over this row. */
  dropActive: boolean;
  drop?: HTMLAttributes<HTMLElement> | undefined;
  /** Dragging the row places the project among the others. */
  dragSource?: HTMLAttributes<HTMLElement> | undefined;
  /** A muted state where nothing needs attention (a code folder whose runtime sleeps); shown open or closed. */
  quietLabel?: string | undefined;
  onToggle: () => void;
  onOpen: () => void;
  onNewChat: () => void;
  onMenu: (x: number, y: number) => void;
}

/** The pin of a pinned project, the dot of a chat that needs you, and a code folder's quiet state; the chat count is not shown. */
function Status(props: {
  mode: ThemeMode;
  pinned: boolean;
  attention: ChatProjectAttention;
  quietLabel?: string | undefined;
}): JSX.Element | null {
  const { mode, attention } = props;
  const palette = paletteFor(mode);
  const needsYou = attention.needsYou > 0;
  if (!props.pinned && !needsYou && !props.quietLabel) return null;
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 2, flexShrink: 0 }}>
      {props.quietLabel ? (
        <span
          style={{ ...sizeStyle("badge", "medium"), color: palette.inkMuted, whiteSpace: "nowrap" }}
        >
          {props.quietLabel}
        </span>
      ) : null}
      {props.pinned ? <PinMark mode={mode} /> : null}
      {needsYou ? <SessionStatusBadge mode={mode} status="needsApproval" /> : null}
    </span>
  );
}

/** "New chat in <name>" and the actions menu, over the row's trailing end while it is hovered or focused. */
function HoverActions(props: {
  mode: ThemeMode;
  project: ChatProjectSummary;
  onNewChat: () => void;
  onMenu: (x: number, y: number) => void;
}): JSX.Element {
  const { mode, project } = props;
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
        label={uiText("chatTree.newChatIn", { name: project.name })}
        glyph="plus"
        size={controlSizes.miniIcon}
        onClick={props.onNewChat}
      />
      <ToolbarButton
        mode={mode}
        label={uiText("chatTree.projectActions")}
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

export function ChatProjectRow(props: ChatProjectRowProps): JSX.Element {
  const { mode, project, expanded, attention } = props;
  const palette = paletteFor(mode);
  const [revealed, setRevealed] = useState(false);
  const spoken: string[] = [uiText("chatTree.chatCount", { count: props.chatCount })];
  if (project.pinned) spoken.push(uiText("sessions.row.pinned"));
  if (attention.needsYou > 0) spoken.push(uiText("chatTree.needsYou"));
  if (attention.running > 0) spoken.push(uiText("chatTree.running", { n: attention.running }));
  if (props.quietLabel) spoken.push(props.quietLabel);
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>): void => {
    if (event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey)) {
      const rect = event.currentTarget.getBoundingClientRect();
      props.onMenu(rect.left + 12, rect.bottom - 4);
    } else if (event.key === "ArrowRight" && !expanded) props.onToggle();
    else if (event.key === "ArrowLeft" && expanded) props.onToggle();
    else return;
    event.preventDefault();
  };
  return (
    <div
      style={{ position: "relative" }}
      onMouseEnter={() => setRevealed(true)}
      onMouseLeave={() => setRevealed(false)}
      onFocus={() => setRevealed(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setRevealed(false);
      }}
      {...props.drop}
      {...props.dragSource}
    >
      <div
        className={props.selected ? undefined : "cx-hover-row"}
        style={{
          width: "100%",
          display: "flex",
          alignItems: "center",
          height: controlSizes.row,
          padding: `0 6px 0 ${CHAT_TREE.rowPadding}px`,
          borderRadius: radii.row,
          ...(props.dropActive
            ? {
                background: withAlpha(palette.accent, 0.14),
                boxShadow: `inset 0 0 0 1px ${palette.accentFill}`
              }
            : selectedRowCardStyle(sidebarDerivedColors(palette), props.selected)),
          transition: `background ${motion.quick}, box-shadow ${motion.quick}`
        }}
      >
        <button
          type="button"
          aria-expanded={expanded}
          aria-label={`${expanded ? uiText("chatTree.collapse") : uiText("chatTree.expand")} ${project.name}`}
          title={expanded ? uiText("chatTree.collapse") : uiText("chatTree.expand")}
          onClick={props.onToggle}
          style={{
            width: CHAT_TREE.chevronColumn,
            marginInlineEnd: CHAT_TREE.columnGap,
            alignSelf: "stretch",
            flexShrink: 0,
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "flex-start",
            color: palette.inkMuted
          }}
        >
          <span
            aria-hidden="true"
            style={{
              display: "inline-flex",
              transform: expanded ? "rotate(90deg)" : "none",
              transition: `transform ${motion.quick}`
            }}
          >
            <PhosphorGlyph id="caret-right" size={iconSizes.chevron} />
          </span>
        </button>
        <button
          type="button"
          aria-haspopup="menu"
          aria-keyshortcuts="Shift+F10"
          aria-current={props.selected ? "page" : undefined}
          aria-label={`${project.name}, ${spoken.join(", ")}`}
          onClick={props.onOpen}
          onKeyDown={onKeyDown}
          onContextMenu={(event) => {
            event.preventDefault();
            props.onMenu(event.clientX, event.clientY);
          }}
          data-project-id={project.id}
          style={{
            flex: 1,
            minWidth: 0,
            display: "flex",
            alignItems: "center",
            alignSelf: "stretch",
            textAlign: "start"
          }}
        >
          <ProjectBadge
            mode={mode}
            iconId={project.icon}
            colorId={project.color}
            size={CHAT_TREE.badgeSize}
            glyphSize={iconSizes.tiny}
          />
          <span
            style={{
              marginInlineStart: CHAT_TREE.badgeGap,
              minWidth: 0,
              ...sizeStyle("body", "regular"),
              color: palette.ink,
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis"
            }}
          >
            {project.name}
          </span>
          <span style={{ flex: 1, minWidth: 6 }} />
          {revealed ? (
            <span style={{ width: controlSizes.miniIcon * 2, flexShrink: 0 }} aria-hidden="true" />
          ) : (
            <Status
              mode={mode}
              pinned={project.pinned === true}
              attention={attention}
              quietLabel={props.quietLabel}
            />
          )}
        </button>
      </div>
      {revealed ? (
        <HoverActions
          mode={mode}
          project={project}
          onNewChat={props.onNewChat}
          onMenu={props.onMenu}
        />
      ) : null}
    </div>
  );
}
