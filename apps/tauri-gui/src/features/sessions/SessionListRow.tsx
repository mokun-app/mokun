/**
 * One sidebar session row: a single 36 pt line — pin / automation-run glyphs,
 * the title (truncates first), an automation run's short note (muted, danger
 * when failed or paused) and one
 * status badge from the runtime's `sessionActivity` (spinner while running,
 * needs approval, needs input, failed — any live chat, focused or in the
 * background). Selected = filled surface without a border, hover a lighter
 * fill. Right-click, Shift+F10, the Menu key and the "…" shown on hover or
 * focus open the context menu; F2
 * renames and Delete asks for confirmation (Windows/Linux list conventions).
 */

import { chatDisplayTitle } from "../../application/session-title.js";
import { memo, useState, type JSX, type KeyboardEvent as ReactKeyboardEvent } from "react";
import type { SessionSummary } from "../../application/session-store.js";
import { usePhaseLockedAnimation } from "../../ui/primitives/use-phase-locked-animation.js";
import type { SessionRowStatus } from "../../application/session-activity.js";
import {
  paletteFor,
  sidebarDerivedColors,
  type ThemeMode,
  controlSizes,
  motion,
  radii,
  iconSizes,
  sizeStyle,
  roleStyle,
  weights,
  tintColor,
  sidebarMetrics,
  selectedRowCardStyle
} from "../../ui/theme/tokens.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import { runRowStatus } from "../../domain/agent-run-chat.js";
import { sessionDateLabel, sessionRowTooltip } from "./session-date-label.js";
import { CHAT_ROW_INSET, NAV_ROW } from "./SidebarNavRow.js";
import { uiText } from "../../i18n/ui-text.js";

export interface SessionListRowProps {
  mode: ThemeMode;
  session: SessionSummary;
  selected: boolean;
  /** Badge from the runtime's activity row; null = idle or not loaded. */
  status: SessionRowStatus | null;
  /** The run completed in the background and the chat was not opened since (runtime `unseenCompletions`): a blue dot. */
  done?: boolean;
  /** Context menu currently open for this row (Swift focus ring). */
  menuOpen: boolean;
  renaming: boolean;
  /** The draft title; only the renaming row receives it, so typing re-renders one row. */
  renameValue: string;
  /**
   * Handlers take the row's id / session instead of closing over it, so the
   * list passes one stable function to every row and a stream-driven list
   * render skips the rows that did not change.
   */
  onRenameValue: (value: string) => void;
  onCommitRename: (id: string) => void;
  onCancelRename: () => void;
  onSelect: (id: string) => void;
  onOpenMenu: (id: string, x: number, y: number) => void;
  onStartRename: (session: SessionSummary) => void;
  onRequestDelete: (session: SessionSummary) => void;
}

/** The glyph before a row's title when an agent started the chat. */
export function TitleMarks({
  mode,
  session
}: {
  mode: ThemeMode;
  session: SessionSummary;
}): JSX.Element | null {
  if (!session.origin) return null;
  return (
    <span
      role="img"
      aria-label={uiText("agents.run.row.label")}
      style={{ color: paletteFor(mode).inkSecondary, marginInlineEnd: 6 }}
    >
      <PhosphorGlyph id="lightning" size={iconSizes.tiny} />
    </span>
  );
}

/** The one pin form of every list that shows chats or projects: a quiet glyph at the row's trailing end, after the title (sorting puts a pinned row first). */
export function PinMark({ mode, label }: { mode: ThemeMode; label?: string }): JSX.Element {
  return (
    <span
      role="img"
      aria-label={label ?? uiText("sessions.row.pinned")}
      style={{ flexShrink: 0, display: "inline-flex", padding: 4, color: paletteFor(mode).railInk }}
    >
      <PhosphorGlyph id="push-pin" size={iconSizes.tiny} />
    </span>
  );
}

/** The row's trailing marks: pinned, the status dot, and a worktree of its own. */
function RowEndMarks({
  mode,
  session,
  badge
}: {
  mode: ThemeMode;
  session: SessionSummary;
  badge: SessionBadge | null;
}): JSX.Element {
  return (
    <>
      {session.pinnedAt !== undefined ? <PinMark mode={mode} /> : null}
      {badge ? <SessionStatusBadge mode={mode} status={badge} /> : null}
      {session.worktreePath ? <WorktreeMark mode={mode} branch={session.gitBranch} /> : null}
    </>
  );
}

function WorktreeMark({ mode, branch }: { mode: ThemeMode; branch: string | undefined }) {
  return (
    <span
      role="img"
      aria-label={uiText("sessions.worktree.rowLabel")}
      title={branch ? uiText("sessions.worktree.branchTooltip", { branch }) : undefined}
      style={{ flexShrink: 0, display: "inline-flex", color: paletteFor(mode).railInk }}
    >
      <PhosphorGlyph id="git-branch" size={iconSizes.tiny} />
    </span>
  );
}

/** An automation run's note after the title: how it started, or what needs the user. */
function RunNote({
  mode,
  session,
  status
}: {
  mode: ThemeMode;
  session: SessionSummary;
  status: SessionRowStatus | null;
}): JSX.Element | null {
  if (!session.origin) return null;
  const note = runRowStatus(session.origin, status);
  const palette = paletteFor(mode);
  return (
    <span
      style={{
        flexShrink: 0,
        maxWidth: "50%",
        ...sizeStyle("caption", "medium"),
        color: note.tone === "danger" ? palette.danger : palette.inkMuted,
        whiteSpace: "nowrap",
        overflow: "hidden",
        textOverflow: "ellipsis"
      }}
    >
      {note.text}
    </span>
  );
}

/** Accessible label and tone per badge; asks, running and done are one dot, an error stays a mark. */
const STATUS_BADGE: Readonly<
  Record<SessionBadge, { label: string; tone: "rail" | "muted" | "apricot" | "blue" | "danger" }>
> = {
  running: { label: uiText("sessions.row.status.running"), tone: "rail" },
  needsApproval: { label: uiText("sessions.row.status.needsApproval"), tone: "apricot" },
  needsInput: { label: uiText("sessions.row.status.needsInput"), tone: "apricot" },
  done: { label: uiText("sessions.row.status.done"), tone: "blue" },
  error: { label: uiText("sessions.row.status.error"), tone: "danger" }
};

/** A row's badge: the runtime status, or `done` for a finished run nobody has opened. */
export type SessionBadge = SessionRowStatus | "done";

/** The one status badge of a chat row (also the Design tree's): a pulsing dot (muted running, apricot waiting on the user, blue done) or a warning mark. */
export function SessionStatusBadge({
  mode,
  status
}: {
  mode: ThemeMode;
  status: SessionBadge;
}): JSX.Element {
  const palette = paletteFor(mode);
  const badge = STATUS_BADGE[status];
  const color = {
    rail: palette.railInk,
    muted: palette.inkMuted,
    apricot: palette.accentFill,
    blue: tintColor(mode, "blue"),
    danger: palette.danger
  }[badge.tone];
  return (
    <span
      role="status"
      aria-label={badge.label}
      title={badge.label}
      data-status={status}
      style={{ flexShrink: 0, display: "inline-flex", padding: 4, color }}
    >
      {status === "error" ? (
        <PhosphorGlyph id="warning" size={iconSizes.caption} />
      ) : (
        <StatusPulseDot pulsing={status !== "done"} calm={status === "running"} />
      )}
    </span>
  );
}

/** `calm`: working chats breathe in place; the attention dots keep the halo pulse. */
function StatusPulseDot({ pulsing, calm }: { pulsing: boolean; calm: boolean }): JSX.Element {
  const ref = usePhaseLockedAnimation<HTMLSpanElement>(pulsing);
  return (
    <span
      ref={ref}
      className="cx-pulse-dot"
      data-pulsing={pulsing}
      data-calm={calm}
      aria-hidden="true"
    />
  );
}

function RenameField(props: SessionListRowProps): JSX.Element {
  const { mode, session } = props;
  const palette = paletteFor(mode);
  const derived = sidebarDerivedColors(palette);
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: 8,
        padding: `0 ${NAV_ROW.insetX}px 0 ${CHAT_ROW_INSET}`,
        height: sidebarMetrics.rowHeight
      }}
    >
      <input
        aria-label={uiText("sessions.row.titleLabel")}
        placeholder={uiText("sessions.row.renamePlaceholder")}
        value={props.renameValue}
        autoFocus
        onFocus={(event) => event.currentTarget.select()}
        onChange={(event) => props.onRenameValue(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") props.onCommitRename(session.id);
          if (event.key === "Escape") props.onCancelRename();
        }}
        style={{
          flex: 1,
          minWidth: 0,
          height: 32,
          borderRadius: radii.toolbarButton,
          border: `1px solid ${derived.renameStroke}`,
          background: derived.renameFill,
          color: palette.ink,
          padding: "0 10px",
          ...sizeStyle("label", "medium"),
          fontFamily: "inherit"
        }}
      />
      <button
        type="button"
        aria-label={uiText("sessions.row.saveTitle")}
        className="cx-chrome-btn"
        onClick={() => props.onCommitRename(session.id)}
        style={{
          width: 28,
          height: 28,
          borderRadius: radii.toolbarButton,
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          color: palette.inkMuted,
          flexShrink: 0
        }}
      >
        <PhosphorGlyph id="check" size={iconSizes.inline} />
      </button>
    </div>
  );
}

function SessionListRowView(props: SessionListRowProps): JSX.Element {
  const { mode, session, selected, status, done, menuOpen, renaming } = props;
  const badge: SessionBadge | null = status ?? (done && !selected ? "done" : null);
  const palette = paletteFor(mode);
  const derived = sidebarDerivedColors(palette);
  const title = chatDisplayTitle(session.title);
  const [revealed, setRevealed] = useState(false);

  if (renaming) return <RenameField {...props} />;

  const onKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>): void => {
    if (event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey)) {
      const rect = event.currentTarget.getBoundingClientRect();
      props.onOpenMenu(session.id, rect.left + 12, rect.bottom - 4);
    } else if (event.key === "F2") props.onStartRename(session);
    else if (event.key === "Delete") props.onRequestDelete(session);
    else return;
    event.preventDefault();
    event.stopPropagation();
  };

  const ring = menuOpen ? `inset 0 0 0 2px ${palette.accentFill}` : undefined;

  return (
    <div
      style={{ position: "relative" }}
      onMouseEnter={() => setRevealed(true)}
      onMouseLeave={() => setRevealed(false)}
      onFocus={() => setRevealed(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setRevealed(false);
      }}
    >
      <button
        type="button"
        aria-current={selected ? "true" : undefined}
        aria-label={uiText("sessions.row.label", {
          title,
          date: sessionDateLabel(session.updatedAt)
        })}
        aria-haspopup="menu"
        aria-keyshortcuts="Shift+F10 F2 Delete"
        title={sessionRowTooltip(title, session.updatedAt)}
        className={selected ? undefined : "cx-hover-row"}
        onClick={() => props.onSelect(session.id)}
        onKeyDown={onKeyDown}
        onContextMenu={(event) => {
          event.preventDefault();
          props.onOpenMenu(session.id, event.clientX, event.clientY);
        }}
        style={{
          width: "100%",
          display: "flex",
          alignItems: "center",
          gap: 6,
          height: sidebarMetrics.rowHeight,
          padding: `0 ${NAV_ROW.insetX}px 0 ${CHAT_ROW_INSET}`,
          borderRadius: NAV_ROW.radius,
          textAlign: "start",
          ...selectedRowCardStyle(derived, selected, ring),
          transition: `background ${motion.quick}, box-shadow ${motion.quick}`
        }}
      >
        <span
          className="cx-chat-title"
          style={{
            flex: session.origin ? "0 1 auto" : 1,
            minWidth: 0,
            ...roleStyle("body", "inherit"),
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
        <RunNote mode={mode} session={session} status={status} />
        {session.origin ? <span style={{ flex: 1 }} /> : null}
        {revealed ? (
          <span style={{ width: controlSizes.miniIcon, flexShrink: 0 }} aria-hidden="true" />
        ) : (
          <RowEndMarks mode={mode} session={session} badge={badge} />
        )}
      </button>
      {revealed ? (
        <ToolbarButton
          mode={mode}
          label={uiText("nav.sessionList.actions")}
          glyph="dots-three"
          size={controlSizes.miniIcon}
          onClick={(event) => {
            const box = event.currentTarget.getBoundingClientRect();
            props.onOpenMenu(session.id, box.left, box.bottom + 4);
          }}
          style={{
            position: "absolute",
            top: "50%",
            insetInlineEnd: NAV_ROW.insetX - 2,
            transform: "translateY(-50%)"
          }}
        />
      ) : null}
    </div>
  );
}

export const SessionListRow = memo(SessionListRowView);
