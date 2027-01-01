/**
 * The merge dialog of a chat's worktree: the commit message for what is still
 * uncommitted (written by Mokun, open to change), the merge, and the way on
 * from a conflict. The runtime decides; this asks and reports.
 */

import { useRef, useState } from "react";
import { showToast } from "../../application/toast-store.js";
import {
  combineRequestText,
  mergeRefusalText,
  mergedNotice,
  type MergeOutcome,
  type WorktreeSummary,
  type WorktreeSummaryOutcome
} from "../../domain/session-worktree.js";

export interface WorktreeMergePort {
  load: (sessionId: string) => Promise<WorktreeSummaryOutcome>;
  merge: (sessionId: string, message?: string) => Promise<MergeOutcome>;
  /** The message Mokun wrote for these paths; null when it could not. */
  draft: (paths: readonly string[]) => Promise<string | null>;
  /** Sends the chat an ordinary message; resolves to why it was not taken, or null. */
  combine: (text: string) => Promise<string | null>;
}

export interface WorktreeMergeState {
  summary: WorktreeSummary;
  message: string;
  drafting: boolean;
  /** Mokun could not write the message. */
  draftFailed: boolean;
  busy: boolean;
  error: string | null;
  /** The files both sides changed: the dialog's conflict state. */
  conflict: string[] | null;
}

export interface WorktreeMergeFlow {
  state: WorktreeMergeState | null;
  open: (summary: WorktreeSummary) => void;
  close: () => void;
  edit: (message: string) => void;
  confirm: () => Promise<void>;
  combine: () => Promise<void>;
}

const opened = (summary: WorktreeSummary, message = ""): WorktreeMergeState => ({
  summary,
  message,
  drafting: false,
  draftFailed: false,
  busy: false,
  error: null,
  conflict: null
});

export function useWorktreeMerge(sessionId: string, port: WorktreeMergePort): WorktreeMergeFlow {
  const [state, setState] = useState<WorktreeMergeState | null>(null);
  // Each opening counts, so a late answer never lands in a later dialog.
  const opening = useRef(0);
  // What the user typed: it outlives a closed dialog, until the merge is made.
  const written = useRef("");
  const writtenFor = useRef(sessionId);
  const patch = (change: Partial<WorktreeMergeState>): void =>
    setState((prev) => (prev ? { ...prev, ...change } : prev));

  const write = async (paths: readonly string[], own: number): Promise<void> => {
    const before = written.current;
    patch({ drafting: true, draftFailed: false });
    const text = await port.draft(paths).catch(() => null);
    if (own !== opening.current) return;
    patch({ drafting: false });
    // What the user typed meanwhile stays.
    if (written.current !== before) return;
    if (text === null) patch({ draftFailed: true });
    else patch({ message: text });
  };

  const open = (summary: WorktreeSummary): void => {
    opening.current += 1;
    if (writtenFor.current !== sessionId) written.current = "";
    writtenFor.current = sessionId;
    setState(opened(summary, written.current));
    if (summary.uncommitted.length > 0 && written.current === "")
      void write(summary.uncommitted, opening.current);
  };
  const close = (): void => {
    opening.current += 1;
    setState(null);
  };
  const edit = (message: string): void => {
    written.current = message;
    patch({ message });
  };

  /** Files turned up since the dialog opened: read them, so they can be named a message. */
  const reload = async (own: number): Promise<void> => {
    const read = await port.load(sessionId);
    if (own !== opening.current || !read.ok) return;
    patch({ summary: read.summary });
    if (read.summary.uncommitted.length > 0) await write(read.summary.uncommitted, own);
  };

  const confirm = async (): Promise<void> => {
    if (!state || state.busy) return;
    const own = opening.current;
    patch({ busy: true, error: null });
    const commits = state.summary.uncommitted.length > 0;
    const outcome = await port.merge(sessionId, commits ? state.message : undefined);
    // Said even when the dialog is gone by now: the merge was made.
    if (outcome.kind === "merged") showToast(mergedNotice(outcome), { isError: false });
    if (outcome.kind === "merged") written.current = "";
    if (own !== opening.current) return;
    if (outcome.kind === "merged") return close();
    if (outcome.code === "conflict" && outcome.files.length > 0) {
      return patch({ busy: false, conflict: outcome.files });
    }
    patch({ busy: false, error: mergeRefusalText(outcome) });
    if (outcome.code === "uncommitted") await reload(own);
  };

  const combine = async (): Promise<void> => {
    if (!state?.conflict) return;
    const text = combineRequestText(state.summary, state.conflict);
    close();
    const reason = await port.combine(text);
    if (reason !== null) showToast(reason, { isError: true });
  };

  return { state, open, close, edit, confirm, combine };
}
