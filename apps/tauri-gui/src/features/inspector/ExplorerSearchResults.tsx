/**
 * Explorer filter results: runtime fuzzy search (`searchWorkspaceFiles`,
 * gitignore-aware, one ranking for every client) rendered as a flat list with
 * the matched characters highlighted from the returned positions. ↑/↓ rove,
 * Enter opens pinned, Space / click open a preview, ↑ on the first result
 * returns to the filter field.
 */

import { useEffect, useRef, useState, type JSX } from "react";
import { uiText } from "../../i18n/ui-text.js";
import { highlightRuns } from "../../domain/fuzzy-highlight.js";
import { basename } from "../../domain/workspace-path.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { isContextMenuKey } from "./explorer-context-menu.js";
import { ExplorerRow } from "./ExplorerRows.js";
import type { RowBadge } from "./explorer-model.js";
import type { TreeEntry } from "./explorer-tree.js";

export interface SearchHit {
  path: string;
  positions: number[];
}

export type SearchFiles = (query: string, limit: number) => Promise<SearchHit[]>;

const SEARCH_DEBOUNCE_MS = 120;
const SEARCH_LIMIT = 200;

/** Debounced runtime search; `null` results = no active query. */
export function useExplorerSearch(query: string, searchFiles: SearchFiles, revision: number) {
  const [results, setResults] = useState<SearchHit[] | null>(null);
  const [failed, setFailed] = useState(false);
  const trimmed = query.trim();
  useEffect(() => {
    if (trimmed.length === 0) {
      setResults(null);
      setFailed(false);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      searchFiles(trimmed, SEARCH_LIMIT).then(
        (hits) => {
          if (cancelled) return;
          setFailed(false);
          setResults(hits);
        },
        () => {
          if (cancelled) return;
          setFailed(true);
          setResults([]);
        }
      );
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [trimmed, searchFiles, revision]);
  return { results, failed };
}

export function ExplorerSearchResults({
  mode,
  results,
  badgeFor,
  activePath,
  focusNonce,
  onOpenFile,
  onMenu,
  onExitTop
}: {
  mode: ThemeMode;
  results: SearchHit[];
  badgeFor: (path: string) => RowBadge | null;
  activePath: string | null;
  focusNonce: number;
  onOpenFile?: ((path: string, options: { pinned: boolean }) => void) | undefined;
  onMenu: (entry: TreeEntry, x: number, y: number, keyboard: boolean) => void;
  onExitTop: () => void;
}): JSX.Element {
  const listRef = useRef<HTMLDivElement | null>(null);
  const [focused, setFocused] = useState(0);

  useEffect(() => setFocused(0), [results]);
  useEffect(() => {
    if (focusNonce === 0) return;
    listRef.current?.querySelector<HTMLElement>('[role="treeitem"][tabindex="0"]')?.focus();
  }, [focusNonce]);

  const focusIndex = (index: number): void => {
    setFocused(index);
    requestAnimationFrame(() =>
      listRef.current?.querySelector<HTMLElement>(`[data-index="${index}"]`)?.focus()
    );
  };

  return (
    <div
      ref={listRef}
      role="tree"
      aria-label={uiText("inspector.explorer.results")}
      style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: 8 }}
    >
      {results.map((hit, index) => {
        const entry = { path: hit.path, name: basename(hit.path), isDirectory: false };
        const slash = hit.path.lastIndexOf("/");
        return (
          <ExplorerRow
            key={hit.path}
            mode={mode}
            entry={entry}
            depth={0}
            expanded={false}
            showPath
            active={hit.path === activePath}
            selected={index === focused}
            badge={badgeFor(hit.path)}
            nameRuns={highlightRuns(entry.name, hit.positions, slash + 1)}
            dirRuns={highlightRuns(slash === -1 ? "" : hit.path.slice(0, slash), hit.positions)}
            rowProps={{
              role: "treeitem",
              "aria-level": 1,
              "aria-selected": index === focused,
              "aria-label": hit.path,
              "aria-haspopup": "menu",
              "data-path": hit.path,
              tabIndex: index === focused ? 0 : -1,
              title: hit.path,
              "data-index": index,
              onClick: () => {
                setFocused(index);
                onOpenFile?.(hit.path, { pinned: false });
              },
              onDoubleClick: () => onOpenFile?.(hit.path, { pinned: true }),
              onContextMenu: (event) => {
                event.preventDefault();
                onMenu(entry, event.clientX, event.clientY, false);
              },
              onKeyDown: (event) => {
                if (isContextMenuKey(event)) {
                  event.preventDefault();
                  const rect = event.currentTarget.getBoundingClientRect();
                  onMenu(entry, rect.left + 16, rect.bottom, true);
                } else if (event.key === "ArrowDown") {
                  event.preventDefault();
                  focusIndex(Math.min(results.length - 1, index + 1));
                } else if (event.key === "ArrowUp") {
                  event.preventDefault();
                  if (index === 0) onExitTop();
                  else focusIndex(index - 1);
                } else if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  onOpenFile?.(hit.path, { pinned: event.key === "Enter" });
                }
              }
            }}
          />
        );
      })}
    </div>
  );
}
