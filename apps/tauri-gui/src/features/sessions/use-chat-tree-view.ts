/**
 * The Chat tree's fold state: which projects are open (kept across launches)
 * and which "Show more" choices were taken (kept for the window only).
 */

import { useCallback, useState } from "react";
import {
  persistExpandedChatProjects,
  readExpandedChatProjects
} from "../../application/chat-project-expanded.js";
import { withFolderExpanded } from "../../application/design-folder-view.js";
import { defaultStorage } from "../../application/storage.js";

export interface ChatTreeView {
  expanded: ReadonlySet<string>;
  /** `open` forces the state; absent toggles. */
  setExpanded: (projectId: string, open?: boolean) => void;
  showsAllProjects: boolean;
  setShowsAllProjects: (value: boolean) => void;
  /** Projects whose chat list is shown in full. */
  fullyListed: ReadonlySet<string>;
  setFullyListed: (projectId: string, value: boolean) => void;
  /** Automation folds that are unfolded (`AutomationRuns.id`); kept for the window only. */
  unfolded: ReadonlySet<string>;
  toggleFold: (foldId: string) => void;
}

/** `storageKey`: where the open folds are remembered (the Code tab keeps its own). */
export function useChatTreeView(storageKey?: string): ChatTreeView {
  const [expanded, setExpandedSet] = useState<ReadonlySet<string>>(() =>
    readExpandedChatProjects(defaultStorage(), storageKey)
  );
  const [showsAllProjects, setShowsAllProjects] = useState(false);
  const [fullyListed, setListed] = useState<ReadonlySet<string>>(() => new Set());

  const setExpanded = useCallback(
    (projectId: string, open?: boolean): void => {
      setExpandedSet((current) => {
        const next = withFolderExpanded(current, projectId, open);
        if (next !== current) persistExpandedChatProjects(next, defaultStorage(), storageKey);
        return next;
      });
    },
    [storageKey]
  );
  const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(() => new Set());
  const toggleFold = useCallback((foldId: string): void => {
    setUnfolded((current) => {
      const next = new Set(current);
      if (!next.delete(foldId)) next.add(foldId);
      return next;
    });
  }, []);
  const setFullyListed = useCallback((projectId: string, value: boolean): void => {
    setListed((current) => {
      if (current.has(projectId) === value) return current;
      const next = new Set(current);
      if (value) next.add(projectId);
      else next.delete(projectId);
      return next;
    });
  }, []);
  return {
    expanded,
    setExpanded,
    showsAllProjects,
    setShowsAllProjects,
    fullyListed,
    setFullyListed,
    unfolded,
    toggleFold
  };
}
