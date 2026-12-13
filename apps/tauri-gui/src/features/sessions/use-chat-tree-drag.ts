/**
 * The tree's two drags. A chat row dropped on a project row or the "Chats"
 * header moves the chat; a project row dropped between project rows places it
 * there. Both follow the pointer (`usePointerDrag`); each kind answers only
 * its own targets. The menu's "Move to Project…" and "Move up / down" are the
 * keyboard-reachable equivalents.
 */

import { useCallback, useState, type HTMLAttributes } from "react";
import type { InsertEdge } from "../../application/project-order.js";
import { markedUnder, usePointerDrag } from "../../ui/primitives/use-pointer-drag.js";

export interface ProjectInsertion {
  projectId: string;
  edge: InsertEdge;
}

export interface ChatTreeDrag {
  /** The target under a chat drag: a project id, or the shared space's. */
  over: string | null;
  /** A chat is held: the "Chats" section shows as a drop target even when it has no chats. */
  chatHeld: boolean;
  /** Where a dragged project would land: the line drawn between rows. */
  insertion: ProjectInsertion | null;
  source: (sessionId: string) => HTMLAttributes<HTMLElement>;
  target: (projectId: string) => HTMLAttributes<HTMLElement>;
  /** The drag handle of a project row. */
  projectSource: (projectId: string) => HTMLAttributes<HTMLElement>;
  /** A project's whole block, which a dragged project is placed before or after. */
  projectTarget: (projectId: string) => HTMLAttributes<HTMLElement>;
}

type Dragged = { kind: "chat" | "project"; id: string };

const CHAT_TARGET = "data-chat-drop";
const PROJECT_TARGET = "data-project-block";

export function useChatTreeDrag(input: {
  /** The project holding a chat; null for one that is not in the tree. */
  projectOf: (sessionId: string) => string | null;
  onDrop: (sessionId: string, projectId: string) => void;
  /** The edge a drop on `targetId` takes (the asked one, or the other when that changes nothing); null when the drop moves nothing. */
  placeEdge: (sourceId: string, targetId: string, edge: InsertEdge) => InsertEdge | null;
  onPlace: (sourceId: string, targetId: string, edge: InsertEdge) => void;
}): ChatTreeDrag {
  const { projectOf, onDrop, placeEdge, onPlace } = input;
  const [over, setOver] = useState<string | null>(null);
  const [insertion, setInsertion] = useState<ProjectInsertion | null>(null);
  const [chatHeld, setChatHeld] = useState(false);

  /** The project a held chat would move into under the pointer; null when it takes none. */
  const chatTarget = (chatId: string, event: PointerEvent): string | null => {
    const target = markedUnder(event, CHAT_TARGET);
    const home = projectOf(chatId);
    return target && home !== null && home !== target.value ? target.value : null;
  };
  /** Where a held project would land under the pointer: the block, the side asked for and the side it takes. */
  const projectTargetAt = (
    projectId: string,
    event: PointerEvent
  ): { id: string; asked: InsertEdge; edge: InsertEdge } | null => {
    const target = markedUnder(event, PROJECT_TARGET);
    if (!target) return null;
    const asked: InsertEdge =
      event.clientY < target.box.top + target.box.height / 2 ? "before" : "after";
    const edge = placeEdge(projectId, target.value, asked);
    return edge ? { id: target.value, asked, edge } : null;
  };

  const press = usePointerDrag<Dragged>({
    onMove: (held, event) => {
      if (held.kind === "chat") {
        setChatHeld(true);
        return setOver(chatTarget(held.id, event));
      }
      const target = projectTargetAt(held.id, event);
      setInsertion((previous) =>
        target
          ? previous?.projectId === target.id && previous.edge === target.edge
            ? previous
            : { projectId: target.id, edge: target.edge }
          : null
      );
    },
    onDrop: (held, event) => {
      if (held.kind === "chat") {
        const projectId = chatTarget(held.id, event);
        if (projectId) onDrop(held.id, projectId);
        return;
      }
      const target = projectTargetAt(held.id, event);
      if (target) onPlace(held.id, target.id, target.asked);
    },
    onEnd: () => {
      setOver(null);
      setInsertion(null);
      setChatHeld(false);
    }
  });

  const source = useCallback(
    (sessionId: string) => press({ kind: "chat", id: sessionId }),
    [press]
  );
  const projectSource = useCallback(
    (projectId: string) => press({ kind: "project", id: projectId }),
    [press]
  );
  const target = useCallback(
    (projectId: string): HTMLAttributes<HTMLElement> =>
      ({ [CHAT_TARGET]: projectId }) as HTMLAttributes<HTMLElement>,
    []
  );
  const projectTarget = useCallback(
    (projectId: string): HTMLAttributes<HTMLElement> =>
      ({ [PROJECT_TARGET]: projectId }) as HTMLAttributes<HTMLElement>,
    []
  );

  return { over, insertion, chatHeld, source, target, projectSource, projectTarget };
}
