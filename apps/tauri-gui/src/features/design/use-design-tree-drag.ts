/**
 * Drag a design onto a folder row (or the loose section) to move it. The drag
 * follows the pointer (`usePointerDrag`); a move onto the folder the design is
 * already in is no drop target. Hovering a closed folder opens it after a
 * beat, so a design can be dropped among its designs.
 */

import { useCallback, useEffect, useRef, useState, type HTMLAttributes } from "react";
import { markedUnder, usePointerDrag } from "../../ui/primitives/use-pointer-drag.js";
import { isMoveNoop, type DesignSidebarModel } from "./design-folder-tree.js";

/** How long a dragged design hovers over a closed folder before it opens (Finder's spring-loaded folders). */
const SPRING_OPEN_MS = 700;
/** Carries a folder id; empty for the loose section. */
const FOLDER_TARGET = "data-design-drop";

export interface DesignTreeDrag {
  draggingId: string | null;
  /** The target under the drag: a folder id, null = the loose section, undefined = none. */
  over: string | null | undefined;
  source: (designId: string) => HTMLAttributes<HTMLElement>;
  target: (folderId: string | null) => HTMLAttributes<HTMLElement>;
}

export function useDesignTreeDrag(input: {
  model: DesignSidebarModel;
  expanded: ReadonlySet<string>;
  onMove: (designId: string, folderId: string | null) => void;
  onOpenFolder: (folderId: string) => void;
}): DesignTreeDrag {
  const { model, expanded, onMove, onOpenFolder } = input;
  const spring = useRef<{ folderId: string; timer: number } | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [over, setOver] = useState<string | null | undefined>(undefined);

  const clearSpring = useCallback((): void => {
    if (spring.current) window.clearTimeout(spring.current.timer);
    spring.current = null;
  }, []);
  useEffect(() => clearSpring, [clearSpring]);

  /** The folder (null: the loose section) a held design would move into under the pointer; undefined when none takes it. */
  const folderUnder = (designId: string, event: PointerEvent): string | null | undefined => {
    const target = markedUnder(event, FOLDER_TARGET);
    if (!target) return undefined;
    const folderId = target.value === "" ? null : target.value;
    return isMoveNoop(model, designId, folderId) ? undefined : folderId;
  };

  const source = usePointerDrag<string>({
    onStart: setDraggingId,
    onMove: (designId, event) => {
      const folderId = folderUnder(designId, event);
      setOver(folderId);
      if (!folderId || expanded.has(folderId)) return clearSpring();
      if (spring.current?.folderId === folderId) return;
      clearSpring();
      spring.current = {
        folderId,
        timer: window.setTimeout(() => onOpenFolder(folderId), SPRING_OPEN_MS)
      };
    },
    onDrop: (designId, event) => {
      const folderId = folderUnder(designId, event);
      if (folderId !== undefined) onMove(designId, folderId);
    },
    onEnd: () => {
      clearSpring();
      setDraggingId(null);
      setOver(undefined);
    }
  });

  const target = useCallback(
    (folderId: string | null): HTMLAttributes<HTMLElement> =>
      ({ [FOLDER_TARGET]: folderId ?? "" }) as HTMLAttributes<HTMLElement>,
    []
  );

  return { draggingId, over, source, target };
}
