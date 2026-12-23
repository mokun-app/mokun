/**
 * The memory list's reads (Swift `MemoryViewModel`): the debounced search, the category filter, and how many
 * rows are loaded. The newest read wins; an older answer that arrives late is dropped.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { uiText } from "../../i18n/ui-text.js";
import {
  MEMORY_PAGE_SIZE,
  MEMORY_SEARCH_DEBOUNCE_MS,
  memoryRowsLeftOut,
  type MemoryActions
} from "./memory-model.js";

type Listed = Awaited<ReturnType<MemoryActions["list"]>>;

/** An answer and the read it belongs to. */
interface Loaded extends Listed {
  search: string;
  limit: number;
}

const NOTHING_LOADED: Loaded = { memories: [], total: 0, search: "", limit: MEMORY_PAGE_SIZE };

export interface MemoryList {
  loaded: Loaded;
  loading: boolean;
  error: string | null;
  setError: (error: string | null) => void;
  query: string;
  setQuery: (query: string) => void;
  category: string | null;
  selectCategory: (category: string | null) => void;
  /** The store holds matching rows beyond the loaded ones. */
  hasMore: boolean;
  showMore: () => void;
  reload: () => void;
}

export function useMemoryList(actions: MemoryActions, memoryDisabled: boolean): MemoryList {
  const [query, setQuery] = useState("");
  const [loaded, setLoaded] = useState<Loaded>(NOTHING_LOADED);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [category, setCategory] = useState<string | null>(null);
  const newest = useRef(0);
  /** A list that starts over reads one page, or everything while a category narrows it. */
  const startLimit = useRef(MEMORY_PAGE_SIZE);
  startLimit.current =
    category === null ? MEMORY_PAGE_SIZE : Math.max(MEMORY_PAGE_SIZE, loaded.total);

  const read = useCallback(
    (search: string, limit: number): void => {
      newest.current += 1;
      const mine = newest.current;
      setLoading(true);
      void actions
        .list(search, limit)
        .then((result) => {
          if (mine !== newest.current) return;
          setLoaded({ ...result, search, limit });
          setError(null);
        })
        .catch(() => {
          if (mine === newest.current) setError(uiText("memory.view.loadFailed"));
        })
        .finally(() => {
          if (mine === newest.current) setLoading(false);
        });
    },
    [actions]
  );

  useEffect(() => {
    if (memoryDisabled) {
      setLoaded(NOTHING_LOADED);
      setLoading(false);
      setError(null);
      return;
    }
    setLoading(true);
    const timer = setTimeout(() => read(query, startLimit.current), MEMORY_SEARCH_DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      newest.current += 1;
    };
  }, [read, query, memoryDisabled]);

  const hasMore = memoryRowsLeftOut(loaded.memories.length, loaded.limit, loaded.total);
  return {
    loaded,
    loading,
    error,
    setError,
    query,
    setQuery,
    category,
    // The loaded rows answer at once; when the store holds more, the rest is read too, so a category is
    // never shown cut short.
    selectCategory: (next) => {
      setCategory(next);
      if (next !== null && hasMore) read(query, loaded.total);
    },
    hasMore,
    showMore: () => read(query, loaded.limit + MEMORY_PAGE_SIZE),
    reload: () => read(query, loaded.limit)
  };
}
