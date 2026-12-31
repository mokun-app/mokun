/** The commit list on screen: its search, its pages, and the commit that is open. */

import { useCallback, useEffect, useRef, useState } from "react";
import {
  refreshedHistory,
  type GitHistoryPort,
  type HistoryCommit,
  type HistoryPage
} from "../../application/git-history.js";
import { pollWhileVisible } from "../../app/poll-while-visible.js";

/** A pause in typing, before the whole branch is searched. @provenance design */
const SEARCH_DELAY_MS = 200;
/** The pace of the uncommitted files beside it. @provenance design */
const REFRESH_MS = 4_000;

export interface GitHistoryView {
  query: string;
  setQuery: (query: string) => void;
  /** Null until the first answer. */
  page: HistoryPage | null;
  failed: boolean;
  selected: HistoryCommit | null;
  select: (commit: HistoryCommit | null) => void;
  reload: () => Promise<HistoryPage | null>;
  loadMore: () => void;
}

export function useGitHistory(port: GitHistoryPort): GitHistoryView {
  const [query, setQuery] = useState("");
  const [page, setPage] = useState<HistoryPage | null>(null);
  const [failed, setFailed] = useState(false);
  const [selected, select] = useState<HistoryCommit | null>(null);
  const asked = useRef(query);
  asked.current = query.trim();

  const reload = useCallback(async (): Promise<HistoryPage | null> => {
    const search = asked.current;
    const first = await port.page(search, 0);
    if (asked.current !== search) return null;
    setFailed(first === null);
    if (first) setPage((shown) => refreshedHistory(shown, first));
    return first;
  }, [port]);

  const typed = useRef(false);
  useEffect(() => {
    const timer = window.setTimeout(() => void reload(), typed.current ? SEARCH_DELAY_MS : 0);
    typed.current = true;
    return () => window.clearTimeout(timer);
  }, [query, reload]);
  useEffect(() => pollWhileVisible(() => void reload(), REFRESH_MS), [reload]);

  const loadMore = useCallback(() => {
    const search = asked.current;
    const skip = page?.commits.length ?? 0;
    void port.page(search, skip).then((next) => {
      if (!next || asked.current !== search) return;
      setPage((shown) =>
        shown && shown.commits.length === skip
          ? { ...next, commits: [...shown.commits, ...next.commits] }
          : shown
      );
    });
  }, [page, port]);

  return { query, setQuery, page, failed, selected, select, reload, loadMore };
}
