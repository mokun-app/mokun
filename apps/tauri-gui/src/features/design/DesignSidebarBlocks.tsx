/**
 * The blocks of the Design sidebar tree: a folder with its designs, a design
 * with the chats it opens, the loose designs. They share one `TreeContext`
 * (the sidebar's data, the drag state and the chat actions) so each block's
 * props stay what it draws.
 */

import type { JSX } from "react";
import type { ChatProjectSummary, SessionSummary } from "../../application/session-store.js";
import { uiText } from "../../i18n/ui-text.js";
import { paletteFor, withAlpha, type ThemeMode, sizeStyle } from "../../ui/theme/tokens.js";
import type { DesignTreeFolder } from "./design-folder-tree.js";
import { rolledUpMark, type DesignRunMark } from "./design-run-marks.js";
import {
  BADGE_X,
  DESIGN_INSET,
  FOLDER_GUIDE_X,
  LIST_STYLE,
  TREE,
  nameX
} from "./design-tree-metrics.js";
import { QuietActionRow } from "../sessions/ChatTreeParts.js";
import { NAV_ROW } from "../sessions/SidebarNavRow.js";
import { DesignFolderRow } from "./DesignFolderRow.js";
import type { DesignSidebar, DesignSidebarChats } from "./DesignSidebarTree.js";
import { DesignTreeChatRow, DesignTreeDesignRow, DesignTreeNewChatRow } from "./DesignTreeRows.js";
import type { useDesignChatActions } from "./use-design-chat-actions.js";
import type { DesignTreeDrag } from "./use-design-tree-drag.js";

export interface TreeContext {
  mode: ThemeMode;
  design: DesignSidebar;
  chats: DesignSidebarChats;
  drag: DesignTreeDrag;
  chatActions: ReturnType<typeof useDesignChatActions>;
  /** By design id: what its chats are doing. */
  runMarks: ReadonlyMap<string, DesignRunMark>;
  /** The open design's chats without the archived ones. */
  activeChats: SessionSummary[];
}

/** A one-pixel hairline from the top of its block to `tail` above its bottom. */
function Guide(props: { mode: ThemeMode; x: number; tail: number }): JSX.Element {
  return (
    <span
      aria-hidden="true"
      style={{
        position: "absolute",
        top: 0,
        bottom: props.tail,
        left: props.x,
        width: 1,
        background: withAlpha(paletteFor(props.mode).borderSoft, 0.9)
      }}
    />
  );
}

/** The open design's chats, indented so their text lines up with the design's name. */
function ChatList(props: {
  ctx: TreeContext;
  design: ChatProjectSummary;
  rowLeft: number;
  leading: number;
}): JSX.Element {
  const { ctx, rowLeft, leading } = props;
  return (
    <div style={{ position: "relative" }}>
      <Guide mode={ctx.mode} x={leading + TREE.coverWidth / 2} tail={TREE.chatRowHeight / 2} />
      <ul
        aria-label={uiText("designFolders.sidebar.chatList", { name: props.design.name })}
        style={{
          ...LIST_STYLE,
          paddingInlineStart: nameX(rowLeft, leading) - TREE.chatPadding - rowLeft
        }}
      >
        {ctx.activeChats.map((session) => (
          <li key={session.id}>
            <DesignTreeChatRow
              mode={ctx.mode}
              session={session}
              selected={session.id === ctx.chats.selectedSessionId}
              status={ctx.chats.statusOf(session.id)}
              onOpen={() => ctx.chats.onSelect(session.id)}
              {...ctx.chatActions.rowProps(session)}
            />
          </li>
        ))}
        <li>
          <DesignTreeNewChatRow mode={ctx.mode} onClick={ctx.chats.onCreate} />
        </li>
      </ul>
    </div>
  );
}

export function DesignBlock(props: {
  ctx: TreeContext;
  entry: ChatProjectSummary;
  rowLeft: number;
  leading: number;
  fallbackColor: string | undefined;
}): JSX.Element {
  const { ctx, entry, rowLeft, leading } = props;
  const { design, drag } = ctx;
  const isOpen = entry.id === design.project?.id;
  const showChats = isOpen && design.chatsReady;
  // The open design's own list too: a chat just started is not in the other yet.
  const status = rolledUpMark([
    ctx.runMarks.get(entry.id) ?? null,
    ...(showChats ? ctx.activeChats.map((session) => ctx.chats.statusOf(session.id)) : [])
  ]);
  return (
    <li style={{ paddingInlineStart: rowLeft }}>
      <DesignTreeDesignRow
        mode={ctx.mode}
        project={entry}
        caption={design.caption(entry)}
        typeIcon={design.typeIcon(entry)}
        fallbackColor={props.fallbackColor}
        cover={design.covers[entry.id]}
        selected={isOpen}
        leading={leading}
        status={status}
        dragging={drag.draggingId === entry.id}
        drag={drag.source(entry.id)}
        onOpen={() => design.onOpen(entry.id)}
        onMenu={(x, y) => design.onMenu(entry, x, y)}
        onRename={() => design.onRenameDesign(entry)}
      />
      {showChats ? <ChatList ctx={ctx} design={entry} rowLeft={rowLeft} leading={leading} /> : null}
    </li>
  );
}

export function FolderBlock(props: { ctx: TreeContext; entry: DesignTreeFolder }): JSX.Element {
  const { ctx } = props;
  const { design, drag, mode } = ctx;
  const { folder, designs } = props.entry;
  const expanded = design.expanded.has(folder.id);
  // The guide stops at the middle of the last row — of the chats when that design is open.
  const lastOpen = designs[designs.length - 1]?.id === design.project?.id && design.chatsReady;
  return (
    <li>
      <DesignFolderRow
        mode={mode}
        folder={folder}
        designCount={designs.length}
        expanded={expanded}
        dropActive={drag.over === folder.id}
        drop={drag.target(folder.id)}
        onToggle={() => design.setFolderExpanded(folder.id)}
        onNewDesign={() => design.onNewDesign(folder.id)}
        onMenu={(x, y) => design.onFolderMenu(folder, x, y)}
        onRename={() => design.onRenameFolder(folder)}
        mark={
          expanded ? null : rolledUpMark(designs.map((entry) => ctx.runMarks.get(entry.id) ?? null))
        }
      />
      {expanded ? (
        <div style={{ position: "relative", marginTop: TREE.rowGap }}>
          <Guide
            mode={mode}
            x={FOLDER_GUIDE_X}
            tail={lastOpen ? TREE.chatRowHeight / 2 : TREE.designRowHeight / 2}
          />
          <ul style={LIST_STYLE}>
            {designs.map((entry) => (
              <DesignBlock
                key={entry.id}
                ctx={ctx}
                entry={entry}
                rowLeft={DESIGN_INSET}
                leading={TREE.designPadding}
                fallbackColor={folder.color}
              />
            ))}
          </ul>
          {designs.length === 0 ? (
            <div style={{ paddingInlineStart: DESIGN_INSET + TREE.designPadding - NAV_ROW.insetX }}>
              <QuietActionRow
                mode={mode}
                label={uiText("designFolders.sidebar.newDesign")}
                onClick={() => design.onNewDesign(folder.id)}
              />
            </div>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

/** The designs of no folder; while one is dragged it is also the drop zone for "no project". */
export function LooseSection(props: { ctx: TreeContext }): JSX.Element | null {
  const { ctx } = props;
  const { design, drag, mode } = ctx;
  const palette = paletteFor(mode);
  const { loose, folders } = design.model;
  if (loose.length === 0 && drag.draggingId === null) return null;
  return (
    <section
      aria-label={uiText("designFolders.sidebar.loose")}
      {...drag.target(null)}
      style={{
        borderRadius: TREE.chatRowHeight / 4,
        boxShadow: drag.over === null ? `inset 0 0 0 1.5px ${palette.accentFill}` : "none"
      }}
    >
      {folders.length > 0 || loose.length === 0 ? (
        <h3
          style={{
            margin: 0,
            padding: `14px 0 4px ${BADGE_X}px`,
            ...sizeStyle("sectionLabel", "semibold"),
            color: palette.inkMuted
          }}
        >
          {uiText("designFolders.sidebar.loose")}
        </h3>
      ) : null}
      <ul style={{ ...LIST_STYLE, minHeight: loose.length === 0 ? TREE.designRowHeight : 0 }}>
        {loose.map((entry) => (
          <DesignBlock
            key={entry.id}
            ctx={ctx}
            entry={entry}
            rowLeft={0}
            leading={BADGE_X}
            fallbackColor={undefined}
          />
        ))}
      </ul>
    </section>
  );
}
