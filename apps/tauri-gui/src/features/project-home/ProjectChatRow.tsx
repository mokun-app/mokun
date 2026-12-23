/**
 * One chat of a project home's Chats tab, drawn like a row of the sidebar's chat list: on the page,
 * no frame, a rounded hover fill. Title (medium) with its pin and automation marks, an optional muted
 * line under it, then the files the chat made as quiet text, the runtime's status badge and when it
 * was last active, and the row's menu (the sidebar row's entries). Rename is a field in place of the
 * title.
 */

import { useState, type CSSProperties, type JSX, type KeyboardEvent, type ReactNode } from "react";
import type { SessionBadge } from "../sessions/SessionListRow.js";
import { chatDisplayTitle } from "../../application/session-title.js";
import { PinMark, SessionStatusBadge, TitleMarks } from "../sessions/SessionListRow.js";
import { homeRowDate } from "./project-home-date.js";
import type { SessionSummary } from "../../application/session-store.js";
import { plainPreview, withoutTitleEcho } from "../../domain/plain-preview.js";
import { uiText } from "../../i18n/ui-text.js";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import { TextField } from "../../ui/primitives/TextField.js";
import {
  controlSizes,
  paletteFor,
  radii,
  sizeStyle,
  type ThemeMode
} from "../../ui/theme/tokens.js";

/** The look every row of the home's chat list shares (chat rows and automation folds). */
export function homeRowStyle(mode: ThemeMode): CSSProperties {
  return {
    flex: 1,
    minWidth: 0,
    display: "flex",
    alignItems: "center",
    gap: 12,
    minHeight: controlSizes.row + 14,
    padding: "6px 12px",
    borderRadius: radii.row,
    textAlign: "start",
    color: paletteFor(mode).ink
  };
}

/** Title over an optional muted line, left of whatever trails the row. */
export function HomeRowText(props: {
  mode: ThemeMode;
  title: ReactNode;
  detail?: string | undefined;
}): JSX.Element {
  const palette = paletteFor(props.mode);
  const line = { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } as const;
  return (
    <span style={{ flex: 1, minWidth: 0, display: "grid", gap: 1 }}>
      <span style={{ ...sizeStyle("body", "medium"), ...line }}>{props.title}</span>
      {props.detail ? (
        <span style={{ ...sizeStyle("caption"), color: palette.inkMuted, ...line }}>
          {props.detail}
        </span>
      ) : null}
    </span>
  );
}

/** The muted line under the title: the preview without its repeat of the title; nothing when empty. */
function previewLine(session: SessionSummary): string | undefined {
  if (!session.preview) return undefined;
  const line = withoutTitleEcho(plainPreview(session.preview), session.title ?? "");
  return line === "" ? undefined : line;
}

/**
 * The rename field in place of a row. It starts from the title of the moment it opens, and only a
 * changed text renames: leaving it untouched must not put back a title that has since moved on.
 */
function RenameChatField(props: {
  mode: ThemeMode;
  title: string;
  onRename: (title: string) => void;
  onCancel: () => void;
}): JSX.Element {
  const [opened] = useState(props.title);
  const [draft, setDraft] = useState(props.title);
  const commit = (): void => (draft === opened ? props.onCancel() : props.onRename(draft));
  return (
    <div style={{ padding: "4px 12px" }}>
      <TextField
        mode={props.mode}
        fluid
        autoFocus
        aria-label={uiText("nav.sessionList.rename")}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") commit();
          if (event.key === "Escape") props.onCancel();
        }}
      />
    </div>
  );
}

/** A long branch name ends in an ellipsis. @provenance design */
const BRANCH_TEXT: CSSProperties = {
  maxWidth: 160,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap"
};

export function ProjectChatRow(props: {
  mode: ThemeMode;
  session: SessionSummary;
  badge: SessionBadge | null;
  /** Files the chat made; zero or unknown shows nothing. */
  fileCount: number;
  renaming: boolean;
  onOpen: (id: string) => void;
  onMenu: (session: SessionSummary, x: number, y: number) => void;
  onRename: (id: string, title: string) => void;
  onCancelRename: () => void;
}): JSX.Element {
  const { mode, session } = props;
  const palette = paletteFor(mode);
  const [engaged, setEngaged] = useState(false);
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>): void => {
    if (event.key !== "ContextMenu" && !(event.key === "F10" && event.shiftKey)) return;
    const box = event.currentTarget.getBoundingClientRect();
    props.onMenu(session, box.left + 12, box.bottom - 4);
    event.preventDefault();
  };
  if (props.renaming) {
    return (
      <RenameChatField
        mode={mode}
        title={session.title ?? ""}
        onRename={(title) => props.onRename(session.id, title)}
        onCancel={props.onCancelRename}
      />
    );
  }
  const quiet = { ...sizeStyle("caption"), color: palette.inkMuted, whiteSpace: "nowrap" } as const;
  return (
    <div
      style={{ position: "relative", display: "flex", alignItems: "center", paddingInlineEnd: 4 }}
      onMouseEnter={() => setEngaged(true)}
      onMouseLeave={() => setEngaged(false)}
      onFocus={() => setEngaged(true)}
      onBlur={() => setEngaged(false)}
    >
      <button
        type="button"
        className="cx-hover-row"
        aria-haspopup="menu"
        aria-keyshortcuts="Shift+F10"
        onClick={() => props.onOpen(session.id)}
        onKeyDown={onKeyDown}
        onContextMenu={(event) => {
          event.preventDefault();
          props.onMenu(session, event.clientX, event.clientY);
        }}
        style={homeRowStyle(mode)}
      >
        <HomeRowText
          mode={mode}
          detail={previewLine(session)}
          title={
            <>
              <TitleMarks mode={mode} session={session} />
              {chatDisplayTitle(session.title)}
            </>
          }
        />
        {props.fileCount > 0 ? (
          <span style={quiet}>{uiText("projectHome.indexFiles", { count: props.fileCount })}</span>
        ) : null}
        {session.gitBranch ? (
          <span title={session.gitBranch} style={{ ...quiet, ...BRANCH_TEXT }}>
            {session.gitBranch}
          </span>
        ) : null}
        {session.pinnedAt !== undefined ? <PinMark mode={mode} /> : null}
        {props.badge ? <SessionStatusBadge mode={mode} status={props.badge} /> : null}
        <span
          style={{ ...quiet, minWidth: 44, textAlign: "end", fontVariantNumeric: "tabular-nums" }}
        >
          {homeRowDate(session.updatedAt)}
        </span>
      </button>
      <span className="cx-row-actions" data-forced={engaged ? "true" : undefined}>
        <ToolbarButton
          mode={mode}
          label={uiText("nav.sessionList.actions")}
          glyph="dots-three"
          size={controlSizes.miniIcon}
          onClick={(event) => {
            const box = event.currentTarget.getBoundingClientRect();
            props.onMenu(session, box.left, box.bottom + 4);
          }}
        />
      </span>
    </div>
  );
}
