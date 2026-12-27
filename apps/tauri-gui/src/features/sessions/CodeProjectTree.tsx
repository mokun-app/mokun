/**
 * The Code tab's list (Swift `CodeProjectTreeContent`): "Projects" — every
 * code folder a fold with its chats, whichever runtime serves it. The folder in
 * front reads its live `sessionActivity`; the others read what their own
 * runtimes answered the shell's probe, so a chat running in another project
 * shows its status without being opened. The grouping is
 * `code-project-tree.ts`; this view folds and asks, the app routes, the
 * runtimes decide.
 */

import { useEffect, useMemo, useState, type JSX } from "react";
import { droppedOrder, steppedIds } from "../../application/project-order.js";
import type { SessionActivityMap } from "../../application/session-activity.js";
import type { SessionSummary } from "../../application/session-store.js";
import { CODE_EXPANDED_KEY } from "../../application/chat-project-expanded.js";
import { platformCopy, type DesktopPlatform } from "../../domain/capabilities.js";
import { workspacePathKey } from "../../domain/workspace-path.js";
import { uiText } from "../../i18n/ui-text.js";
import { uiAction } from "../../ui/actions/ui-actions.js";
import { ContextMenu, type MenuEntry } from "../../ui/primitives/Menu.js";
import { type ThemeMode } from "../../ui/theme/tokens.js";
import { foldAutomationRuns, visibleChatItems } from "./automation-fold.js";
import { VISIBLE_CHAT_LIMIT, VISIBLE_PROJECT_LIMIT, cutOff } from "./chat-project-tree.js";
import { ChatProjectRow } from "./ChatProjectRow.js";
import { ChatItem, InsertionLine, LIST_STYLE, type RenderChatRow } from "./ChatProjectTree.js";
import { ChatTreeSectionHeader, ChatTreeShowMoreRow, QuietActionRow } from "./ChatTreeParts.js";
import {
  buildCodeProjectTree,
  codeRowState,
  type CodeFrontState,
  codeNodeContaining,
  codeProjectAttention,
  codeSleepVerdict,
  type CodeFolder,
  type CodeProjectNode,
  type CodeSleepVerdict,
  type WorkspaceRuntimes
} from "./code-project-tree.js";
import { chatIndentStyle } from "./SidebarNavRow.js";
import { SidebarListSkeleton } from "./SidebarListSkeleton.js";
import { useChatTreeDrag, type ChatTreeDrag } from "./use-chat-tree-drag.js";
import { useChatTreeView, type ChatTreeView } from "./use-chat-tree-view.js";
import { useCodeFolderRanking } from "./use-code-folder-ranking.js";

const QUIET_LABEL = { asleep: "chatTree.code.asleep", failed: "composer.offlineTitle" } as const;

/** What the Code tab hands the list: its folders, the chats of all of them and what a row can do. */
export interface CodeTreeConfig {
  /** The native recents (code folders), last opened first. */
  folders: CodeFolder[];
  /** The folder in front; null before one is open. */
  active: CodeFolder | null;
  /** The chats of the folder in front: its runtime's own catalog; null until that runtime serves it. */
  activeSessions: SessionSummary[] | null;
  /** The code runtime's every-workspace chat rows (the other folders' chats). */
  sessions: SessionSummary[];
  /** The folder in front has no runtime (asleep, or unreachable). */
  frontState?: CodeFrontState | undefined;
  /** What the shell's runtimes of the other folders answered. */
  runtimes: WorkspaceRuntimes;
  /** The live activity of the folder in front (unseen completions folded in). */
  liveActivity: SessionActivityMap;
  platform: DesktopPlatform;
  onOpenFolder?: (() => void) | undefined;
  /** The folder's name was picked: it comes to the front (its runtime attached or started). */
  onOpenProject: (folder: CodeFolder) => void;
  onNewChatIn: (folder: CodeFolder) => void;
  /** The folder's Settings: its home's Settings tab. */
  onOpenSettings?: ((root: string) => void) | undefined;
  /** The folder whose home is on screen (its row shows selected); null: none. */
  openRoot?: string | null | undefined;
  onOpenInDesign?: (() => void) | undefined;
  onReveal: (folder: CodeFolder) => void;
  onCopyPath: (folder: CodeFolder) => void;
  onSleep: (folder: CodeFolder) => void;
  /** Folders whose terminal the user works in: they are not put to sleep. */
  terminalRoots?: (() => string[]) | undefined;
  /** Absent for a folder without a recents record (nothing to remove). */
  onRemove: (folder: CodeFolder) => void;
}

export interface CodeProjectTreeProps {
  mode: ThemeMode;
  config: CodeTreeConfig;
  selectedSessionId: string | null;
  /** The status of every row: the live one first, else the probed one (`codeChatActivity`). */
  rowActivity: SessionActivityMap;
  renderRow: RenderChatRow;
}

const SLEEP_HINT: Record<Exclude<CodeSleepVerdict, "allowed">, string> = {
  working: uiText("chatTree.code.working"),
  terminalRunning: uiText("chatTree.code.terminalRunning"),
  asleep: uiText("chatTree.code.alreadyAsleep")
};

/** The user's say over a folder's place: its pin and the steps the menu offers. */
interface FolderMoves {
  pinned: boolean;
  togglePin: () => void;
  moveUp: (() => void) | undefined;
  moveDown: (() => void) | undefined;
}

function codeProjectMenuEntries(
  node: CodeProjectNode,
  isActive: boolean,
  verdict: CodeSleepVerdict,
  config: CodeTreeConfig,
  moves: FolderMoves
): MenuEntry[] {
  const folder = node.folder;
  const item = (
    id: string,
    label: string,
    icon: string,
    onSelect: () => void,
    extra: Partial<Extract<MenuEntry, { kind: "item" }>> = {}
  ): MenuEntry => ({ kind: "item", id, label, icon, onSelect, ...extra });
  const entries: MenuEntry[] = [
    item("new-chat", uiText("chatTree.newChatIn", { name: folder.name }), "plus", () =>
      config.onNewChatIn(folder)
    )
  ];
  const settings = config.onOpenSettings;
  if (settings) {
    entries.push(
      item("settings", uiText("projects.card.settingsMenu"), "gear", () => settings(folder.root))
    );
  }
  entries.push(
    item(
      "pin",
      uiText(moves.pinned ? "chatTree.unpin" : "chatTree.pin"),
      "push-pin",
      moves.togglePin
    )
  );
  if (moves.moveUp) {
    entries.push(item("move-up", uiText("chatTree.moveUp"), "arrow-up", moves.moveUp));
  }
  if (moves.moveDown) {
    entries.push(item("move-down", uiText("chatTree.moveDown"), "arrow-down", moves.moveDown));
  }
  if (isActive && config.onOpenInDesign) {
    const design = uiAction("design.open");
    entries.push(item("design", design.label, design.glyph, config.onOpenInDesign));
  }
  entries.push(
    item("reveal", platformCopy(config.platform).revealInFileManager, "arrow-square-out", () =>
      config.onReveal(folder)
    ),
    item("copy-path", uiText("shell.switcher.copyWorkspacePath"), "copy", () =>
      config.onCopyPath(folder)
    ),
    item("sleep", uiText("chatTree.code.sleep"), "moon", () => config.onSleep(folder), {
      disabled: verdict !== "allowed",
      hint: verdict === "allowed" ? undefined : SLEEP_HINT[verdict]
    })
  );
  if (folder.recentId) {
    entries.push(
      item("remove", uiText("chatTree.code.remove"), "minus-circle", () => config.onRemove(folder))
    );
  }
  return entries;
}

function CodeProjectBlock(props: {
  p: CodeProjectTreeProps;
  view: ChatTreeView;
  drag: ChatTreeDrag;
  node: CodeProjectNode;
  activeId: string | null;
  onMenu: (node: CodeProjectNode, x: number, y: number) => void;
}): JSX.Element {
  const { p, view, drag, node, activeId } = props;
  const expanded = view.expanded.has(node.id);
  const cut = visibleChatItems(foldAutomationRuns(node.sessions, node.id), {
    showsAll: view.fullyListed.has(node.id),
    openSessionId: p.selectedSessionId
  });
  const row = codeRowState(node, activeId, p.config);
  const context = { ...p, view, activity: p.rowActivity, level: 1 };
  const insertion = drag.insertion?.projectId === node.id ? drag.insertion.edge : null;
  return (
    <li style={{ position: "relative" }} {...drag.projectTarget(node.id)}>
      {insertion ? <InsertionLine mode={p.mode} edge={insertion} /> : null}
      <ChatProjectRow
        mode={p.mode}
        project={node.project}
        chatCount={node.sessions.length}
        attention={codeProjectAttention(
          node,
          activeId,
          p.config.liveActivity,
          p.config.runtimes,
          p.selectedSessionId
        )}
        quietLabel={row.quiet ? uiText(QUIET_LABEL[row.quiet]) : undefined}
        expanded={expanded}
        selected={p.config.openRoot != null && workspacePathKey(p.config.openRoot) === node.id}
        dropActive={false}
        dragSource={drag.projectSource(node.id)}
        onToggle={() => view.setExpanded(node.id)}
        onOpen={() => p.config.onOpenProject(node.folder)}
        onNewChat={() => p.config.onNewChatIn(node.folder)}
        onMenu={(x, y) => props.onMenu(node, x, y)}
      />
      {expanded ? (
        <ul
          aria-label={node.folder.name}
          style={{ ...LIST_STYLE, ...chatIndentStyle(1), marginTop: 2 }}
        >
          {cut.visible.map((item) => (
            <ChatItem key={item.id} p={context} item={item} />
          ))}
          {cut.hidden > 0 ? (
            <li>
              <ChatTreeShowMoreRow
                mode={p.mode}
                title={uiText("chatTree.showMoreChats", { n: cut.hidden })}
                onClick={() => view.setFullyListed(node.id, true)}
              />
            </li>
          ) : view.fullyListed.has(node.id) && node.sessions.length > VISIBLE_CHAT_LIMIT ? (
            <li>
              <ChatTreeShowMoreRow
                mode={p.mode}
                title={uiText("chatTree.showLess")}
                onClick={() => view.setFullyListed(node.id, false)}
              />
            </li>
          ) : null}
          {row.loading && node.sessions.length === 0 ? (
            <li>
              <SidebarListSkeleton mode={p.mode} rows={2} label={uiText("chatTree.loadingChats")} />
            </li>
          ) : null}
          {node.sessions.length === 0 && !row.loading && row.quiet !== "failed" ? (
            <li>
              <QuietActionRow
                mode={p.mode}
                label={uiText("nav.sessionList.newChat")}
                onClick={() => p.config.onNewChatIn(node.folder)}
              />
            </li>
          ) : null}
        </ul>
      ) : null}
    </li>
  );
}

export function CodeProjectTree(props: CodeProjectTreeProps): JSX.Element | null {
  const { mode, config, selectedSessionId } = props;
  const view = useChatTreeView(CODE_EXPANDED_KEY);
  const { ranking, setPinned, setOrder } = useCodeFolderRanking();
  const nodes = useMemo(
    () =>
      buildCodeProjectTree(
        config.folders,
        config.active,
        config.activeSessions,
        config.sessions,
        ranking
      ),
    [config.folders, config.active, config.activeSessions, config.sessions, ranking]
  );
  const projects = useMemo(() => nodes.map((node) => node.project), [nodes]);
  // The Chat tree's own placing: a dragged folder lands before or after another one.
  const drag = useChatTreeDrag({
    projectOf: () => null,
    onDrop: () => undefined,
    placeEdge: (sourceId, targetId, edge) =>
      droppedOrder(projects, sourceId, targetId, edge)?.edge ?? null,
    onPlace: (sourceId, targetId, edge) => {
      const dropped = droppedOrder(projects, sourceId, targetId, edge);
      if (dropped) setOrder(dropped.ids);
    }
  });
  const activeId = config.active ? workspacePathKey(config.active.root) : null;
  const openId = codeNodeContaining(nodes, selectedSessionId)?.id ?? activeId;
  const { setExpanded } = view;
  // The folder in front and the open chat's folder are never folded away.
  useEffect(() => {
    if (openId) setExpanded(openId, true);
  }, [openId, setExpanded]);
  const [menu, setMenu] = useState<{ node: CodeProjectNode; x: number; y: number } | null>(null);

  const activeIsWorking = Object.values(config.liveActivity).some(
    (row) => row.generating || row.pendingPermission || row.pendingUserInput
  );
  const cut = cutOff(
    nodes,
    VISIBLE_PROJECT_LIMIT,
    view.showsAllProjects,
    (node) => node.id === openId
  );
  const moves = (target: CodeProjectNode): FolderMoves => {
    const step = (by: -1 | 1): (() => void) | undefined => {
      const ids = steppedIds(projects, target.id, by);
      return ids ? () => setOrder(ids) : undefined;
    };
    const pinned = target.project.pinned === true;
    return {
      pinned,
      togglePin: () => setPinned(target.id, !pinned),
      moveUp: step(-1),
      moveDown: step(1)
    };
  };
  // No folder and no way to open one: a title over nothing is left out.
  if (nodes.length === 0 && !config.onOpenFolder) return null;
  return (
    <section aria-label={uiText("chatTree.projects")}>
      <ChatTreeSectionHeader
        mode={mode}
        title={uiText("chatTree.projects")}
        add={
          config.onOpenFolder && nodes.length > 0
            ? { label: uiText("shell.switcher.openAnother"), onAdd: config.onOpenFolder }
            : undefined
        }
      />
      <ul style={LIST_STYLE}>
        {nodes.length === 0 && config.onOpenFolder ? (
          <li>
            <QuietActionRow
              mode={mode}
              glyph="plus"
              label={uiText("shell.switcher.openAnother")}
              onClick={config.onOpenFolder}
            />
          </li>
        ) : null}
        {cut.visible.map((node) => (
          <CodeProjectBlock
            key={node.id}
            p={props}
            view={view}
            drag={drag}
            node={node}
            activeId={activeId}
            onMenu={(target, x, y) => setMenu({ node: target, x, y })}
          />
        ))}
        {cut.hidden > 0 ? (
          <li>
            <ChatTreeShowMoreRow
              mode={mode}
              title={uiText("chatTree.showMore", { n: cut.hidden })}
              onClick={() => view.setShowsAllProjects(true)}
            />
          </li>
        ) : null}
      </ul>
      {menu ? (
        <ContextMenu
          mode={mode}
          label={uiText("chatTree.projectActions")}
          x={menu.x}
          y={menu.y}
          onClose={() => setMenu(null)}
          entries={codeProjectMenuEntries(
            menu.node,
            menu.node.id === activeId,
            codeSleepVerdict(
              menu.node,
              config.frontState ? null : activeId,
              activeIsWorking,
              config.runtimes,
              config.terminalRoots?.()
            ),
            config,
            moves(menu.node)
          )}
        />
      ) : null}
    </section>
  );
}
