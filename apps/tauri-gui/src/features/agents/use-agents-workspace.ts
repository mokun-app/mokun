/**
 * What the Agents page keeps while the user is elsewhere: which screen is open,
 * the open editor's working state and the dry runs it started. It lives with
 * the app shell, not in the page, so opening a run's chat from the editor
 * (or any other page) and coming back finds the same editor, dry-run panel
 * included.
 */

import { useCallback, useMemo, useRef, useState } from "react";
import type { AgentDraft, AgentSheetKind } from "../../domain/agent-editor.js";
import type { AgentView } from "../../domain/agents.js";

export type Screen =
  | { kind: "overview" }
  | {
      kind: "edit";
      key: number;
      draft: AgentDraft;
      original: AgentView | null;
      sheet?: AgentSheetKind;
      sheetIndex?: number;
      focusPrompt?: boolean;
      focusHandle?: boolean;
      /** Opened from a skipped or blocked result: the readiness check runs on arrival. */
      showCheck?: boolean;
    };

/** The editor's own state at the moment it was left; restored when the same screen mounts again. */
export interface EditorSnapshot {
  draft: AgentDraft;
  /** The draft as last saved, as a comparable string. */
  baseline: string;
  savedHandle: string | null;
  locked: boolean;
  /** What the file digested to when the editor last saw it. */
  loadedDigest: string | undefined;
  /** Session of the dry run the panel follows. */
  dryTarget: string | null;
  highlight: readonly string[];
}

/** What one editor mount needs from the workspace. */
export interface EditorParking {
  snapshot: EditorSnapshot | undefined;
  park: (snapshot: EditorSnapshot) => void;
}

export interface AgentsWorkspace {
  screen: Screen;
  /** Replaces the screen; the previous editor's snapshot is dropped. */
  show: (next: Screen) => void;
  parkingFor: (key: number) => EditorParking;
  /** The open editor reports whether it has unsaved edits. */
  setDirty: (dirty: boolean) => void;
  /** Unsaved edits in the open editor or in the one parked while another page shows. */
  isDirty: () => boolean;
}

/** The draft as one comparable string: what "unsaved changes" means. */
export const draftSnapshot = (draft: AgentDraft): string => JSON.stringify(draft);

/** The handle of the agent an editor screen is about. */
export function screenHandle(screen: Screen): string | null {
  if (screen.kind !== "edit") return null;
  return screen.original?.name ?? (screen.draft.handle || null);
}

export function useAgentsWorkspace(): AgentsWorkspace {
  const [screen, setScreen] = useState<Screen>({ kind: "overview" });
  const live = useRef<Screen>(screen);
  const parked = useRef<{ key: number; snapshot: EditorSnapshot } | null>(null);
  const dirty = useRef(false);

  const show = useCallback((next: Screen): void => {
    live.current = next;
    parked.current = null;
    dirty.current = false;
    setScreen(next);
  }, []);

  const setDirty = useCallback((value: boolean): void => {
    dirty.current = value;
  }, []);

  // The probe outlives the page: an editor parked behind a run chat still holds unsaved edits.
  const isDirty = useCallback(
    (): boolean =>
      dirty.current ||
      (parked.current !== null &&
        draftSnapshot(parked.current.snapshot.draft) !== parked.current.snapshot.baseline),
    []
  );

  const parkingFor = useCallback(
    (key: number): EditorParking => ({
      snapshot: parked.current?.key === key ? parked.current.snapshot : undefined,
      // An unmount caused by leaving the editor (Save, Back) must not keep its state.
      park: (snapshot) => {
        if (live.current.kind === "edit" && live.current.key === key) {
          parked.current = { key, snapshot };
        }
      }
    }),
    []
  );

  return useMemo(
    () => ({ screen, show, parkingFor, setDirty, isDirty }),
    [screen, show, parkingFor, setDirty, isDirty]
  );
}
