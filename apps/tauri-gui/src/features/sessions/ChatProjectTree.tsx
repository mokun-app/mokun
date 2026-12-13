/**
 * The Chat tab's list (Swift `ChatProjectTreeContent`): "Projects" — each chat
 * project a fold with its chats — and "Chats", the chats that belong to no
 * project, one unlabelled run. An empty section shows one quiet row or no title at all. The grouping is `chat-project-tree.ts`;
 * this view folds, drops and asks, and the runtime decides.
 */

import { useEffect, type HTMLAttributes, type JSX } from "react";
import type { SessionActivityMap } from "../../application/session-activity.js";
import type { ChatProjectSummary, SessionSummary } from "../../application/session-store.js";
import type { SessionMoveOutcome } from "../../application/session-move.js";
import { SHARED_CHAT_PROJECT_ID } from "../../domain/new-chat-target.js";
import { uiText } from "../../i18n/ui-text.js";
import { layers, paletteFor, radii, type ThemeMode } from "../../ui/theme/tokens.js";
import {
  chatProjectAttention,
  projectIdContaining,
  visibleProjects,
  type ChatProjectNode,
  type ChatProjectTree as Tree,
  VISIBLE_CHAT_LIMIT,
  VISIBLE_PROJECT_LIMIT
} from "./chat-project-tree.js";
import { ChatProjectRow } from "./ChatProjectRow.js";
import { ChatAutomationFoldRow } from "./ChatAutomationFoldRow.js";
import {
  foldAutomationRuns,
  foldMark,
  itemContains,
  visibleChatItems,
  type ChatListItem
} from "./automation-fold.js";
import { ChatTreeSectionHeader, ChatTreeShowMoreRow, QuietActionRow } from "./ChatTreeParts.js";
import type { ChatTreeDrag } from "./use-chat-tree-drag.js";
import type { ChatTreeView } from "./use-chat-tree-view.js";
import type { StartRequest } from "../../application/start-chat.js";
import { chatIndentStyle } from "./SidebarNavRow.js";

/** What the Chat tab hands the list on top of the chats: the projects and what their rows can do. */
export interface ChatTreeConfig {
  /** Every chat project (the shared space included); designs never. */
  projects: ChatProjectSummary[];
  onNewProject: () => void;
  /** The sidebar's own "New chat" (no project): the "+" of the Chats header. */
  onNewChat?: (() => void) | undefined;
  /** The project's name was picked: its home opens in the main area (no chat is focused). */
  onOpenProject: (project: ChatProjectSummary) => void;
  /** The project whose home is open: its row is the selected one. */
  openProjectId: string | null;
  onNewChatIn: (project: ChatProjectSummary) => void;
  /** The Automations page on a new automation that lives in the project. */
  onNewAutomationIn: (project: ChatProjectSummary) => void;
  /** A project home's prompt: a new chat in the project, its first message sent. */
  onStartChatIn: (project: ChatProjectSummary, request: StartRequest) => Promise<void>;
  onOpenProjectSettings: (project: ChatProjectSummary) => void;
  onTogglePin: (project: ChatProjectSummary) => void;
  /** Every tree project's id in the order they should have; the refusal is shown as it is. */
  onReorderProjects: (ids: string[]) => Promise<void>;
  onRevealStorage: (project: ChatProjectSummary) => void;
  onCopyStoragePath: (project: ChatProjectSummary) => void;
  /** Hides the project from the lists; the runtime's refusal is shown as it is. */
  onArchiveProject: (project: ChatProjectSummary) => Promise<void>;
  /** Archived projects: their chats stay out of the tree (the Archive page lists them). */
  archivedProjectIds: ReadonlySet<string>;
  /** Rejects with the reason when the project could not be deleted. */
  onDeleteProject: (project: ChatProjectSummary) => Promise<void>;
  /** The one move flight (sheet, drop and undo); the runtime decides. */
  moveSession: (
    sessionId: string,
    projectId: string,
    copyMemories: boolean
  ) => Promise<SessionMoveOutcome>;
}

/** A chat row of the tree: the list's own row, with the drag handlers of its `<li>`. */
export type RenderChatRow = (
  session: SessionSummary,
  rowProps: HTMLAttributes<HTMLLIElement>
) => JSX.Element;

export interface ChatProjectTreeProps {
  mode: ThemeMode;
  tree: Tree;
  view: ChatTreeView;
  drag: ChatTreeDrag;
  config: ChatTreeConfig;
  selectedSessionId: string | null;
  activity: SessionActivityMap;
  renderRow: RenderChatRow;
  onProjectMenu: (project: ChatProjectSummary, x: number, y: number) => void;
}

export const LIST_STYLE = {
  listStyle: "none",
  margin: 0,
  padding: 0,
  display: "flex",
  flexDirection: "column",
  gap: 2
} as const;

/** What a chat list row needs of its tree (the Chat tab's and the Code tab's). */
export interface ChatItemContext {
  mode: ThemeMode;
  view: Pick<ChatTreeView, "unfolded" | "toggleFold">;
  activity: SessionActivityMap;
  selectedSessionId: string | null;
  renderRow: RenderChatRow;
  /** How deep the list is nested: a project's chats are level 1, the loose chats level 0. */
  level?: number | undefined;
  /** The drag handlers of a chat's `<li>`; none where chats are not dragged. */
  rowProps?: ((sessionId: string) => HTMLAttributes<HTMLLIElement>) | undefined;
}

/** One row of a chat list: a chat, or an automation's runs folded into one (unfolded in place). */
export function ChatItem({ p, item }: { p: ChatItemContext; item: ChatListItem }): JSX.Element {
  const rowProps = (id: string): HTMLAttributes<HTMLLIElement> => p.rowProps?.(id) ?? {};
  if (item.kind === "chat") {
    return <>{p.renderRow(item.session, rowProps(item.session.id))}</>;
  }
  const pinnedOpen = itemContains(item, p.selectedSessionId);
  const open = pinnedOpen || p.view.unfolded.has(item.runs.id);
  return (
    <li>
      <ChatAutomationFoldRow
        mode={p.mode}
        name={item.runs.name}
        count={item.runs.sessions.length}
        open={open}
        pinnedOpen={pinnedOpen}
        mark={foldMark(item.runs, p.activity, p.selectedSessionId)}
        onToggle={() => p.view.toggleFold(item.runs.id)}
      />
      {open ? (
        <ul
          aria-label={item.runs.name}
          style={{ ...LIST_STYLE, ...chatIndentStyle((p.level ?? 0) + 1) }}
        >
          {item.runs.sessions.map((run) => p.renderRow(run, rowProps(run.id)))}
        </ul>
      ) : null}
    </li>
  );
}

/** The line between two project rows a dragged project would land on (half the list gap beyond the block). */
export function InsertionLine(props: { mode: ThemeMode; edge: "before" | "after" }): JSX.Element {
  return (
    <span
      aria-hidden="true"
      data-insertion={props.edge}
      style={{
        position: "absolute",
        insetInline: 0,
        [props.edge === "before" ? "top" : "bottom"]: -2,
        height: 2,
        borderRadius: radii.tick,
        background: paletteFor(props.mode).accent,
        pointerEvents: "none",
        zIndex: layers.content
      }}
    />
  );
}

function itemContext(p: ChatProjectTreeProps, level: number): ChatItemContext {
  return { ...p, level, rowProps: p.drag.source };
}

function ProjectBlock(props: { p: ChatProjectTreeProps; node: ChatProjectNode }): JSX.Element {
  const { p, node } = props;
  const { view, drag } = p;
  const project = node.project;
  const expanded = view.expanded.has(project.id);
  const cut = visibleChatItems(foldAutomationRuns(node.sessions, project.id), {
    showsAll: view.fullyListed.has(project.id),
    openSessionId: p.selectedSessionId
  });
  const insertion = drag.insertion?.projectId === project.id ? drag.insertion.edge : null;
  return (
    <li style={{ position: "relative" }} {...drag.projectTarget(project.id)}>
      {insertion ? <InsertionLine mode={p.mode} edge={insertion} /> : null}
      <ChatProjectRow
        mode={p.mode}
        project={project}
        chatCount={node.sessions.length}
        attention={chatProjectAttention(node.sessions, p.activity, p.selectedSessionId)}
        expanded={expanded}
        selected={p.config.openProjectId === project.id}
        dropActive={drag.over === project.id}
        drop={drag.target(project.id)}
        dragSource={drag.projectSource(project.id)}
        onToggle={() => view.setExpanded(project.id)}
        onOpen={() => p.config.onOpenProject(project)}
        onNewChat={() => p.config.onNewChatIn(project)}
        onMenu={(x, y) => p.onProjectMenu(project, x, y)}
      />
      {expanded ? (
        <ul
          aria-label={project.name}
          style={{ ...LIST_STYLE, ...chatIndentStyle(1), marginTop: 2 }}
        >
          {cut.visible.map((item) => (
            <ChatItem key={item.id} p={itemContext(p, 1)} item={item} />
          ))}
          {cut.hidden > 0 ? (
            <li>
              <ChatTreeShowMoreRow
                mode={p.mode}
                title={uiText("chatTree.showMoreChats", { n: cut.hidden })}
                onClick={() => view.setFullyListed(project.id, true)}
              />
            </li>
          ) : view.fullyListed.has(project.id) && node.sessions.length > VISIBLE_CHAT_LIMIT ? (
            <li>
              <ChatTreeShowMoreRow
                mode={p.mode}
                title={uiText("chatTree.showLess")}
                onClick={() => view.setFullyListed(project.id, false)}
              />
            </li>
          ) : null}
          {node.sessions.length === 0 ? (
            <li>
              <QuietActionRow
                mode={p.mode}
                label={uiText("nav.sessionList.newChat")}
                onClick={() => p.config.onNewChatIn(project)}
              />
            </li>
          ) : null}
        </ul>
      ) : null}
    </li>
  );
}

export function ChatProjectTree(props: ChatProjectTreeProps): JSX.Element {
  const { mode, config, tree, view, drag, selectedSessionId } = props;
  const openProjectId = projectIdContaining(tree, selectedSessionId);
  const { setExpanded } = view;
  // The open chat's project is never folded away behind it.
  useEffect(() => {
    if (openProjectId && openProjectId !== SHARED_CHAT_PROJECT_ID) setExpanded(openProjectId, true);
  }, [openProjectId, setExpanded]);

  const shared = config.projects.find((project) => project.id === SHARED_CHAT_PROJECT_ID);
  const cut = visibleProjects(tree, { showsAll: view.showsAllProjects, openProjectId });
  const total = tree.projects.length;

  return (
    <>
      <section aria-label={uiText("chatTree.projects")}>
        <ChatTreeSectionHeader
          mode={mode}
          title={uiText("chatTree.projects")}
          add={
            total > 0
              ? { label: uiText("chatTree.newProject"), onAdd: config.onNewProject }
              : undefined
          }
        />
        <ul style={LIST_STYLE}>
          {total === 0 ? (
            <li>
              <QuietActionRow
                mode={mode}
                glyph="plus"
                label={uiText("chatTree.newProject")}
                onClick={config.onNewProject}
              />
            </li>
          ) : null}
          {cut.visible.map((node) => (
            <ProjectBlock key={node.project.id} p={props} node={node} />
          ))}
          {cut.hidden > 0 ? (
            <li>
              <ChatTreeShowMoreRow
                mode={mode}
                title={uiText("chatTree.showMore", { n: cut.hidden })}
                onClick={() => view.setShowsAllProjects(true)}
              />
            </li>
          ) : view.showsAllProjects && total > VISIBLE_PROJECT_LIMIT ? (
            <li>
              <ChatTreeShowMoreRow
                mode={mode}
                title={uiText("chatTree.showLess")}
                onClick={() => view.setShowsAllProjects(false)}
              />
            </li>
          ) : null}
        </ul>
      </section>

      {tree.shared.length > 0 || drag.chatHeld ? (
        <section aria-label={uiText("chatTree.chats")}>
          <ChatTreeSectionHeader
            mode={mode}
            title={uiText("chatTree.chats")}
            add={
              config.onNewChat && tree.shared.length > 0
                ? { label: uiText("nav.sessionList.newChat"), onAdd: config.onNewChat }
                : undefined
            }
            dropActive={drag.over === SHARED_CHAT_PROJECT_ID}
            drop={shared ? drag.target(SHARED_CHAT_PROJECT_ID) : undefined}
          />
          <ul style={LIST_STYLE}>
            {foldAutomationRuns(tree.shared, SHARED_CHAT_PROJECT_ID).map((item) => (
              <ChatItem key={item.id} p={itemContext(props, 0)} item={item} />
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}
