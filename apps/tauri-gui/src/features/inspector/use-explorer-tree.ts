/**
 * Explorer tree state: lazily listed directory cache, expanded folders
 * (persisted per root), selection, live refresh on the runtime's
 * `workspaceFilesRevision` (root + every expanded folder, debounced, keeping
 * expansion / selection / scroll), and reveal of a path (ancestors expanded,
 * row scrolled into view). Pure shaping lives in `explorer-tree.ts`.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ancestorsOf } from "../../domain/workspace-path.js";
import { directChildren } from "./explorer-model.js";
import {
  expansionScope,
  loadExpandedFolders,
  saveExpandedFolders,
  type ExplorerRootKind
} from "./explorer-persistence.js";
import {
  directoriesToRefresh,
  flattenVisible,
  remapExpanded,
  sortEntries,
  withoutSubtree,
  type DirListing,
  type TreeEntry
} from "./explorer-tree.js";
import { scheduleRootRetry } from "./explorer-root-retry.js";

export type ListDir = (
  path: string,
  options?: { depth?: number; includeHidden?: boolean }
) => Promise<{ entries: TreeEntry[]; truncated: boolean }>;

const REFRESH_DEBOUNCE_MS = 150;

function withoutFolder(expanded: Set<string>, path: string): Set<string> {
  if (!expanded.has(path)) return expanded;
  const next = new Set(expanded);
  next.delete(path);
  return next;
}

/** Live refresh: a changed `workspaceFilesRevision` re-lists, debounced (the first value does not). */
function useRefreshOnRevision(filesRevision: number, refresh: () => void): void {
  const firstRevision = useRef(filesRevision);
  useEffect(() => {
    if (filesRevision === firstRevision.current) return;
    firstRevision.current = filesRevision;
    const timer = window.setTimeout(() => refresh(), REFRESH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [filesRevision, refresh]);
}

export function useExplorerTree(input: {
  workspaceRoot: string | null;
  /** Which tree `workspaceRoot` is: decides where its expansion is remembered. */
  rootKind?: ExplorerRootKind;
  listDir: ListDir;
  filesRevision: number;
}) {
  const { workspaceRoot, rootKind = "workspace", listDir, filesRevision } = input;
  const [cache, setCache] = useState<Map<string, DirListing>>(new Map());
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [selected, setSelected] = useState<string | null>(null);
  /** Row to scroll into view after the next render (reveal / keyboard). */
  const [scrollTarget, setScrollTarget] = useState<{ path: string; nonce: number } | null>(null);
  const cacheRef = useRef(cache);
  cacheRef.current = cache;
  const expandedRef = useRef(expanded);
  expandedRef.current = expanded;
  const generation = useRef(0);
  const rootRetries = useRef(0);

  const loadDir = useCallback(
    async (path: string): Promise<boolean> => {
      const gen = generation.current;
      setCache((prev) =>
        prev.has(path) ? prev : new Map(prev).set(path, { status: "loading", entries: [] })
      );
      try {
        const listing = await listDir(path, { depth: 1, includeHidden: true });
        if (gen !== generation.current) return false;
        const entries = sortEntries(directChildren(listing.entries, path));
        setCache((prev) => new Map(prev).set(path, { status: "ready", entries }));
        return true;
      } catch {
        if (gen !== generation.current) return false;
        const retry = scheduleRootRetry({
          path,
          root: cacheRef.current.get(""),
          retries: rootRetries,
          generation,
          startedIn: gen,
          reload: () => void loadDir("")
        });
        if (retry) return false;
        setCache((prev) => new Map(prev).set(path, { status: "error", entries: [] }));
        // A remembered folder that vanished stops being expanded.
        if (path.length > 0) setExpanded((prev) => withoutSubtree(prev, path));
        return false;
      }
    },
    [listDir]
  );

  // Workspace switch: fresh cache, remembered expansion, root listing.
  useEffect(() => {
    generation.current += 1;
    rootRetries.current = 0;
    setCache(new Map());
    setSelected(null);
    if (!workspaceRoot) {
      setExpanded(new Set());
      return;
    }
    const remembered = loadExpandedFolders(expansionScope(workspaceRoot, rootKind));
    setExpanded(remembered);
    void loadDir("");
    for (const path of remembered) void loadDir(path);
  }, [workspaceRoot, rootKind, loadDir]);

  useEffect(() => {
    if (workspaceRoot) saveExpandedFolders(expansionScope(workspaceRoot, rootKind), expanded);
  }, [workspaceRoot, rootKind, expanded]);

  const refresh = useCallback(
    (paths?: readonly string[]): void => {
      const targets = paths ?? directoriesToRefresh(cacheRef.current, expandedRef.current);
      for (const path of targets) void loadDir(path);
    },
    [loadDir]
  );

  useRefreshOnRevision(filesRevision, refresh);

  const expand = useCallback(
    (path: string): void => {
      // Collapsed folders are not live-refreshed: re-list on every expand
      // (cached entries stay visible meanwhile).
      void loadDir(path);
      setExpanded((prev) => (prev.has(path) ? prev : new Set(prev).add(path)));
    },
    [loadDir]
  );

  const collapse = useCallback(
    (path: string): void => setExpanded((prev) => withoutFolder(prev, path)),
    []
  );

  const toggle = useCallback(
    (path: string): void => (expandedRef.current.has(path) ? collapse(path) : expand(path)),
    [expand, collapse]
  );

  const select = useCallback((path: string | null, scroll = false): void => {
    setSelected(path);
    if (scroll && path !== null) setScrollTarget({ path, nonce: Date.now() });
  }, []);

  /** Expands every ancestor of `path`, selects it and scrolls it into view. */
  const reveal = useCallback(
    async (path: string, options?: { select?: boolean }): Promise<void> => {
      const ancestors = ancestorsOf(path);
      setExpanded((prev) => {
        const missing = ancestors.filter((dir) => !prev.has(dir));
        return missing.length === 0 ? prev : new Set([...prev, ...missing]);
      });
      await Promise.all(
        ancestors.filter((dir) => !cacheRef.current.has(dir)).map((dir) => loadDir(dir))
      );
      if (options?.select !== false) setSelected(path);
      setScrollTarget({ path, nonce: Date.now() });
    },
    [loadDir]
  );

  /** Expansion + selection follow a rename/move made in the explorer. */
  const followRename = useCallback((from: string, to: string): void => {
    setExpanded((prev) => remapExpanded(prev, from, to));
    setSelected(to);
    setScrollTarget({ path: to, nonce: Date.now() });
  }, []);

  const rows = useMemo(() => flattenVisible(cache, expanded), [cache, expanded]);

  return {
    cache,
    expanded,
    rows,
    selected,
    scrollTarget,
    select,
    expand,
    collapse,
    toggle,
    collapseAll: () => setExpanded(new Set()),
    refresh,
    reveal,
    followRename
  };
}

export type ExplorerTree = ReturnType<typeof useExplorerTree>;
