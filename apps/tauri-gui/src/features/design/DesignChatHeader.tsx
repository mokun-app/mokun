/**
 * The header above an open design's chat (Claude Design's project chip): the
 * project's name with a menu to switch to another chat of the project or
 * start a new one. The way back to all designs is the "‹ Designs" button at the
 * leading edge, the only one in the canvas area. The chats are the runtime's
 * session list of the project's folder; this only lists them.
 */

import { chatDisplayTitle } from "../../application/session-title.js";
import { useState, type JSX } from "react";
import type { SessionSummary } from "../../application/session-store.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { Button } from "../../ui/primitives/Button.js";
import { ContextMenu, type MenuEntry } from "../../ui/primitives/Menu.js";
import { IconTile, ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import { PaneHeader } from "../../ui/primitives/PaneHeader.js";
import { CANVAS_CHROME } from "../chat/CanvasHeader.js";
import {
  controlSizes,
  paletteFor,
  radii,
  type ThemeMode,
  iconSizes,
  tileSizes,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { uiAction } from "../../ui/actions/ui-actions.js";
import { uiText } from "../../i18n/ui-text.js";
import { paddingBox } from "../../ui/theme/logical-box.js";

/** Menu rows: the project's chats (current checked), then New chat. */
export function designChatMenuEntries(input: {
  sessions: ReadonlyArray<Pick<SessionSummary, "id" | "title" | "archivedAt">>;
  selectedSessionId: string | null;
  onSelectSession: (id: string) => void;
  onNewChat: () => void;
}): MenuEntry[] {
  const chats: MenuEntry[] = input.sessions
    .filter((session) => session.archivedAt === undefined)
    .map((session) => ({
      kind: "item",
      id: `chat:${session.id}`,
      label: chatDisplayTitle(session.title),
      icon: session.id === input.selectedSessionId ? "check" : "chat-circle",
      onSelect: () => input.onSelectSession(session.id)
    }));
  return [
    ...(chats.length > 0
      ? [
          { kind: "header" as const, id: "chats", label: uiText("design.chatHeader.chats") },
          ...chats
        ]
      : []),
    {
      kind: "item",
      id: "new",
      label: uiText("design.chatHeader.newChat"),
      icon: "plus",
      onSelect: input.onNewChat
    }
  ];
}

export function DesignChatHeader(props: {
  mode: ThemeMode;
  projectName: string;
  /** The project's output type, as the catalog titles it. */
  typeTitle: string;
  icon: string;
  sessions: ReadonlyArray<Pick<SessionSummary, "id" | "title" | "archivedAt">>;
  selectedSessionId: string | null;
  onSelectSession: (id: string) => void;
  onNewChat: () => void;
  onAllDesigns: () => void;
}): JSX.Element {
  const { mode } = props;
  const palette = paletteFor(mode);
  const back = uiAction("design.back");
  const [menuAt, setMenuAt] = useState<{ x: number; y: number } | null>(null);
  return (
    <>
      {/* As tall as the preview bar beside it, so both rows share one centre line. */}
      <div
        style={{
          height: CANVAS_CHROME.headerHeight,
          flexShrink: 0,
          display: "flex",
          flexDirection: "column",
          justifyContent: "center"
        }}
      >
        <PaneHeader
          mode={mode}
          actions={
            <ToolbarButton
              mode={mode}
              label={uiText("design.chatHeader.newChat")}
              glyph="note-pencil"
              onClick={props.onNewChat}
            />
          }
        >
          <Button
            mode={mode}
            size="compact"
            aria-label={back.label}
            title={back.label}
            onClick={props.onAllDesigns}
            style={{ display: "inline-flex", alignItems: "center", gap: 4, flexShrink: 0 }}
          >
            <PhosphorGlyph id={back.glyph} size={iconSizes.inline} />
            {uiText("design.common.designs")}
          </Button>
          <button
            type="button"
            aria-label={uiText("design.chatHeader.projectMenu", { name: props.projectName })}
            aria-haspopup="menu"
            aria-expanded={menuAt !== null}
            title={
              props.typeTitle ? `${props.projectName} · ${props.typeTitle}` : props.projectName
            }
            className="cx-chrome-btn"
            onClick={(event) => {
              const box = event.currentTarget.getBoundingClientRect();
              setMenuAt(menuAt ? null : { x: box.left, y: box.bottom + 4 });
            }}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 8,
              minWidth: 0,
              height: controlSizes.regularIcon,
              ...paddingBox("0", "4px", "8px"),
              borderRadius: radii.control,
              border: 0,
              background: "transparent",
              color: palette.ink
            }}
          >
            <IconTile
              mode={mode}
              glyph={props.icon}
              size={tileSizes.sm}
              glyphSize={iconSizes.caption}
            />
            <span
              style={{
                ...sizeStyle("body", "semibold"),
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis"
              }}
            >
              {props.projectName}
            </span>
            <span aria-hidden="true" style={{ color: palette.inkMuted, display: "inline-flex" }}>
              <PhosphorGlyph id="caret-down" size={iconSizes.chevron} />
            </span>
          </button>
        </PaneHeader>
      </div>
      {menuAt ? (
        <ContextMenu
          mode={mode}
          label={uiText("design.chatHeader.projectMenu", { name: props.projectName })}
          x={menuAt.x}
          y={menuAt.y}
          entries={designChatMenuEntries(props)}
          onClose={() => setMenuAt(null)}
        />
      ) : null}
    </>
  );
}
