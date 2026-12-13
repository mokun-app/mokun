/**
 * Session-scoped chat Canvas (Swift `ChatCanvasStore`): the shell's canvas
 * fields always describe the focused chat. Render reads the derived snapshot
 * (so a session switch never pairs the previous chat's pin with the new
 * session id), an effect commits the switch, and every canvas action names
 * the session it acts on.
 */

import { useCallback, useEffect, useMemo } from "react";
import {
  shellCanvasClosed,
  shellCanvasExpandedSet,
  shellCanvasFocusTaken,
  shellCanvasOpened,
  shellCanvasSessionSelected,
  type AppShellState
} from "../application/app-shell-store.js";

export interface SessionCanvasCommands {
  /** Shell snapshot whose canvas fields belong to the focused chat. */
  shell: AppShellState;
  openCanvas: (path: string) => void;
  closeCanvas: () => void;
  /** The Canvas page took the keyboard: the wish of the user's open ends. */
  canvasFocusTaken: () => void;
  toggleCanvasExpanded: () => void;
}

export function useSessionCanvas(
  stored: AppShellState,
  setShell: (update: (prev: AppShellState) => AppShellState) => void,
  focusedSessionId: string | null
): SessionCanvasCommands {
  const shell = useMemo(
    () => shellCanvasSessionSelected(stored, focusedSessionId),
    [stored, focusedSessionId]
  );
  useEffect(() => {
    setShell((prev) => shellCanvasSessionSelected(prev, focusedSessionId));
  }, [setShell, focusedSessionId]);
  const openCanvas = useCallback(
    (path: string) => setShell((prev) => shellCanvasOpened(prev, focusedSessionId, path)),
    [setShell, focusedSessionId]
  );
  const canvasFocusTaken = useCallback(
    () => setShell((prev) => shellCanvasFocusTaken(prev)),
    [setShell]
  );
  const closeCanvas = useCallback(
    () => setShell((prev) => shellCanvasClosed(prev, focusedSessionId)),
    [setShell, focusedSessionId]
  );
  const toggleCanvasExpanded = useCallback(
    () =>
      setShell((prev) => {
        const scoped = shellCanvasSessionSelected(prev, focusedSessionId);
        return shellCanvasExpandedSet(scoped, focusedSessionId, !scoped.canvasExpanded);
      }),
    [setShell, focusedSessionId]
  );
  return { shell, openCanvas, closeCanvas, canvasFocusTaken, toggleCanvasExpanded };
}
