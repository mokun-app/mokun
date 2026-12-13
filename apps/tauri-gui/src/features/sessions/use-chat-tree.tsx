/**
 * The Chat tab's tree as one controller: the grouping, the fold state, the
 * drag handlers and the one move flight behind the "Move to Project…" sheet,
 * a drop on a project row and the Undo line (Swift `ChatSessionMoveModel`).
 * The runtime decides whether a move may happen; this asks and words it.
 */

import { useCallback, useMemo, useState, type JSX } from "react";
import { droppedOrder, type InsertEdge } from "../../application/project-order.js";
import { movedText } from "../../application/session-move.js";
import type { ChatProjectSummary, SessionSummary } from "../../application/session-store.js";
import { showToast } from "../../application/toast-store.js";
import { SHARED_CHAT_PROJECT_ID } from "../../domain/new-chat-target.js";
import type { ArchiveUndo } from "./ArchiveUndoLine.js";
import {
  buildChatProjectTree,
  projectIdContaining,
  type ChatProjectTree
} from "./chat-project-tree.js";
import { useChatProjectActions, type ChatProjectActions } from "./ChatProjectActions.js";
import type { ChatTreeConfig } from "./ChatProjectTree.js";
import { ChatSessionMoveDialog } from "./ChatSessionMoveDialog.js";
import { chatDisplayTitle } from "../../application/session-title.js";
import { useChatTreeDrag, type ChatTreeDrag } from "./use-chat-tree-drag.js";
import { useChatTreeView, type ChatTreeView } from "./use-chat-tree-view.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";

export interface ChatTreeController {
  tree: ChatProjectTree;
  view: ChatTreeView;
  drag: ChatTreeDrag;
  projectActions: ChatProjectActions;
  /** "Move to Project…" of a chat row. */
  beginMove: (session: SessionSummary) => void;
  /** The move sheet. */
  layer: JSX.Element | null;
}

export function useChatTree(input: {
  mode: ThemeMode;
  config: ChatTreeConfig | undefined;
  sessions: SessionSummary[];
  /** The list's one Undo line. */
  showUndo: (undo: ArchiveUndo) => void;
}): ChatTreeController {
  const { mode, config, sessions, showUndo } = input;
  const projects = config?.projects;
  const tree = useMemo(
    () => buildChatProjectTree(sessions, projects ?? [], config?.archivedProjectIds),
    [sessions, projects, config?.archivedProjectIds]
  );
  const view = useChatTreeView();
  const projectActions = useChatProjectActions(mode, config);
  const [draft, setDraft] = useState<{ session: SessionSummary; sourceProjectId: string } | null>(
    null
  );

  const projectById = useCallback(
    (id: string): ChatProjectSummary | null =>
      projects?.find((project) => project.id === id) ?? null,
    [projects]
  );
  const opened = useCallback(
    (target: ChatProjectSummary): void => {
      if (target.id !== SHARED_CHAT_PROJECT_ID) view.setExpanded(target.id, true);
    },
    [view]
  );

  const undoMove = useCallback(
    async (session: SessionSummary, back: ChatProjectSummary): Promise<void> => {
      if (!config) return;
      const outcome = await config.moveSession(session.id, back.id, false);
      if (outcome.kind === "refused") showToast(outcome.text, { isError: true });
      else opened(back);
    },
    [config, opened]
  );

  /** A chat dropped on a project row or the Chats header moves at once, without copying memories. */
  const dropOnto = useCallback(
    async (session: SessionSummary, target: ChatProjectSummary): Promise<void> => {
      const sourceId = projectIdContaining(tree, session.id);
      if (!config || !sourceId || sourceId === target.id) return;
      const outcome = await config.moveSession(session.id, target.id, false);
      if (outcome.kind === "refused") {
        showToast(outcome.text, { isError: true });
        return;
      }
      opened(target);
      const source = projectById(sourceId);
      showUndo({
        id: session.id,
        title: chatDisplayTitle(session.title),
        message: movedText(target, source, outcome.result),
        run: source ? () => void undoMove(session, source) : undefined
      });
    },
    [config, tree, opened, projectById, showUndo, undoMove]
  );

  const projectOf = useCallback(
    (sessionId: string) => projectIdContaining(tree, sessionId),
    [tree]
  );
  const placeEdge = useCallback(
    (sourceId: string, targetId: string, edge: InsertEdge): InsertEdge | null =>
      droppedOrder(projects ?? [], sourceId, targetId, edge)?.edge ?? null,
    [projects]
  );
  const onPlace = useCallback(
    (sourceId: string, targetId: string, edge: InsertEdge): void => {
      const dropped = droppedOrder(projects ?? [], sourceId, targetId, edge);
      if (dropped) void config?.onReorderProjects(dropped.ids);
    },
    [projects, config]
  );
  const drag = useChatTreeDrag({
    placeEdge,
    onPlace,
    projectOf,
    onDrop: (sessionId, projectId) => {
      const session = sessions.find((row) => row.id === sessionId);
      const target = projectById(projectId);
      if (session && target) void dropOnto(session, target);
    }
  });

  const beginMove = useCallback(
    (session: SessionSummary): void => {
      const sourceProjectId = projectIdContaining(tree, session.id);
      if (sourceProjectId) setDraft({ session, sourceProjectId });
    },
    [tree]
  );

  const layer =
    config && draft ? (
      <ChatSessionMoveDialog
        mode={mode}
        session={draft.session}
        sourceProjectId={draft.sourceProjectId}
        projects={config.projects}
        move={(projectId, copy) => config.moveSession(draft.session.id, projectId, copy)}
        onMoved={(outcome, target) => {
          setDraft(null);
          opened(target);
          showToast(movedText(target, projectById(draft.sourceProjectId), outcome.result), {
            isError: false
          });
        }}
        onCancel={() => setDraft(null)}
      />
    ) : null;

  return { tree, view, drag, projectActions, beginMove, layer };
}
