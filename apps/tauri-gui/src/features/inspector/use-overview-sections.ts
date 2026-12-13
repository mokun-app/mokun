/**
 * Open/closed state of the Overview's sections per chat, kept in memory for the app's lifetime so
 * a section stays as the user left it when the Overview unmounts (another slot, another chat).
 */

import { useCallback, useSyncExternalStore } from "react";
import {
  overviewSectionOpen,
  overviewSectionSet,
  type OverviewOpenState,
  type OverviewSectionId
} from "./overview-sections.js";

let current: OverviewOpenState = {};
const listeners = new Set<() => void>();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function setSectionOpen(chatId: string | null, id: OverviewSectionId, open: boolean): void {
  const next = overviewSectionSet(current, chatId, id, open);
  if (next === current) return;
  current = next;
  for (const listener of listeners) listener();
}

export interface OverviewSections {
  isOpen: (id: OverviewSectionId) => boolean;
  toggle: (id: OverviewSectionId) => void;
}

export function useOverviewSections(chatId: string | null): OverviewSections {
  const state = useSyncExternalStore(
    subscribe,
    () => current,
    () => current
  );
  return {
    isOpen: useCallback((id) => overviewSectionOpen(state, chatId, id), [state, chatId]),
    toggle: useCallback(
      (id) => setSectionOpen(chatId, id, !overviewSectionOpen(current, chatId, id)),
      [chatId]
    )
  };
}
