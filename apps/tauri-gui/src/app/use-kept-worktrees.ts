/**
 * The kept sub-agent copies of the code project on screen (Swift `KeptWorktreesModel`), asked of
 * its attached runtime. Without that runtime there is nothing to show.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import type { ChatStore } from "../application/chat-store.js";
import { isRecord } from "../domain/is-record.js";
import { keptHere, readKeptWorktrees, type KeptWorktree } from "../domain/kept-worktrees.js";
import { unknownErrorMessage } from "../domain/unknown-error.js";
import type { KeptWorktreesView } from "../features/project-home/KeptWorktrees.js";
import { uiText } from "../i18n/ui-text.js";

export function useKeptWorktrees(input: {
  chatStore: ChatStore;
  connected: boolean;
  root: string;
  /** The other folders the window lists as projects. */
  otherRoots: readonly string[];
}): KeptWorktreesView {
  const { chatStore, connected, root } = input;
  const [listed, setListed] = useState<{ root: string; entries: KeptWorktree[] }>({
    root,
    entries: []
  });
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const shown = useRef(root);
  shown.current = root;

  // A runtime that cannot answer leaves the list as it was.
  const reload = useCallback(async (): Promise<void> => {
    const outcome = await chatStore.executeRaw("listKeptWorktrees", undefined);
    const entries = outcome.kind === "ok" ? readKeptWorktrees(outcome.result) : null;
    if (entries && shown.current === root) setListed({ root, entries });
  }, [chatStore, root]);

  useEffect(() => {
    setFailure(null);
    if (connected) void reload();
    else setListed({ root, entries: [] });
  }, [connected, root, reload]);

  const discard = (entry: KeptWorktree): void => {
    if (busy) return;
    setBusy(true);
    setFailure(null);
    void chatStore
      .executeRaw("discardKeptWorktree", { id: entry.id })
      .then(async (outcome) => {
        if (outcome.kind !== "ok") setFailure(outcome.message);
        else if (isRecord(outcome.result) && outcome.result.success !== true) {
          if (outcome.result.code === "running") setFailure(uiText("keptWorktrees.running"));
          else if (typeof outcome.result.error === "string") setFailure(outcome.result.error);
        }
        await reload();
      })
      .catch((error: unknown) => setFailure(unknownErrorMessage(error)))
      .finally(() => setBusy(false));
  };

  return {
    entries:
      connected && listed.root === root ? keptHere(listed.entries, root, input.otherRoots) : [],
    failure,
    busy,
    discard
  };
}
