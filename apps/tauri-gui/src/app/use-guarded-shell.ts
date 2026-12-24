/**
 * The shell state setter behind the leave guard (`application/leave-guard.ts`):
 * a navigation that would take the user off an Agents editor or a design edit
 * with unsaved changes waits for a "Keep editing" / "Discard" answer instead of applying. While no
 * page is dirty the setter is the plain one.
 */

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction
} from "react";
import type { AppShellState } from "../application/app-shell-store.js";
import {
  createLeaveGuardRegistry,
  type LeaveGuard,
  type LeaveProbe,
  type LeaveScope
} from "../application/leave-guard.js";
import { unsavedEmailDrafts } from "../features/chat/use-email-draft.js";
import { openBoards } from "../features/chat/whiteboard/open-boards.js";

export interface GuardedShell {
  setShell: Dispatch<SetStateAction<AppShellState>>;
  guard: LeaveGuard;
  /** What a quit would throw away: the files with unsaved edits, and when they change. */
  unsaved: {
    names: () => string[];
    subscribe: (listener: () => void) => () => void;
    /** Work a quit can still write by itself (a design edit's drafts). */
    flushable: () => boolean;
    /** Writes it, bounded; the quit asks only about what is left. */
    flush: () => Promise<void>;
  };
  /** What the navigation waiting for the user's answer would lose; null while none waits. */
  held: LeaveScope | null;
  keepEditing: () => void;
  discard: () => void;
}

export function useGuardedShell(
  shell: AppShellState,
  rawSetShell: Dispatch<SetStateAction<AppShellState>>
): GuardedShell {
  const registry = useMemo(createLeaveGuardRegistry, []);
  const latest = useRef(shell);
  latest.current = shell;
  const [held, setHeld] = useState<{
    action: SetStateAction<AppShellState>;
    probe: LeaveProbe;
  } | null>(null);

  // Whiteboards and mail drafts write what they hold before a quit or window close; no navigation loses them.
  useEffect(() => {
    const leave = [openBoards, unsavedEmailDrafts].flatMap((saves) => [
      saves.subscribe(registry.guard.changed),
      registry.guard.register(saves.isDirty, { scope: "autosave", flush: saves.flush })
    ]);
    return () => leave.forEach((off) => off());
  }, [registry]);

  const setShell = useCallback<Dispatch<SetStateAction<AppShellState>>>(
    (action) => {
      if (registry.dirty()) {
        const prev = latest.current;
        const next = typeof action === "function" ? action(prev) : action;
        const probe = registry.blocking(prev, next);
        if (probe) {
          setHeld({ action, probe });
          return;
        }
      }
      rawSetShell(action);
    },
    [registry, rawSetShell]
  );

  return {
    setShell,
    guard: registry.guard,
    unsaved: {
      names: registry.unsavedNames,
      subscribe: registry.subscribe,
      flushable: registry.flushable,
      flush: () => registry.flushPending()
    },
    held: held?.probe.scope ?? null,
    keepEditing: () => setHeld(null),
    discard: () => {
      const waiting = held;
      setHeld(null);
      if (waiting === null) return;
      waiting.probe.discard?.();
      rawSetShell(waiting.action);
    }
  };
}
