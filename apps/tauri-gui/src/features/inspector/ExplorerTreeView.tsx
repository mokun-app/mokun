/**
 * Accessible explorer tree (WAI-ARIA tree pattern, roving tabindex):
 * ↑/↓/Home/End move, ←/→ collapse / expand / climb / step in, Enter opens a
 * file pinned or toggles a folder, Space opens a preview, F2 renames,
 * Delete / Mod+Backspace deletes (confirmed), printable keys type-ahead, and
 * Shift+F10 / ContextMenu open the row menu. Rows drag onto folders (or the
 * tree background = workspace root) to move; in the working-folder tree they
 * also drag into the composer as a file reference. Navigation math is pure in
 * `explorer-tree.ts`; operations run through `use-explorer-ops.ts`.
 */

import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type JSX,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode
} from "react";
import { uiText } from "../../i18n/ui-text.js";
import { paletteFor, withAlpha, type ThemeMode, type ThemePalette } from "../../ui/theme/tokens.js";
import { isContextMenuKey } from "./explorer-context-menu.js";
import { ExplorerEditRow } from "./ExplorerInlineInput.js";
import { ExplorerRow } from "./ExplorerRows.js";
import {
  moveDestination,
  treeKeyAction,
  typeAheadMatch,
  type TreeEntry,
  type VisibleRow
} from "./explorer-tree.js";
import {
  FOLDER_REFERENCE_TARGET,
  reportFolderReferenceDrag
} from "../../application/folder-reference-drag.js";
import { markedUnder, usePointerDrag } from "../../ui/primitives/use-pointer-drag.js";
import {
  NO_FOLDER_ACTIVITY,
  liveRowMark,
  type FolderActivity
} from "../../domain/working-folder-activity.js";
import type { RowBadge } from "./explorer-model.js";
import type { ExplorerOps } from "./use-explorer-ops.js";
import type { ExplorerTree } from "./use-explorer-tree.js";

export interface ExplorerTreeViewProps {
  mode: ThemeMode;
  tree: ExplorerTree;
  ops: ExplorerOps;
  /** The trailing capsule of a path: its git letter or working-folder mark. */
  badgeFor: (path: string) => RowBadge | null;
  changedFolders: ReadonlySet<string>;
  activePath: string | null;
  /** A path to flash with the accent fill (a change the chat just made). */
  highlightPath?: string | null;
  /** The file Mokun reads or writes now (working-folder tree). */
  activity?: FolderActivity;
  /** Rows also drag out as a `#` file reference for the composer (working-folder tree). */
  referenceDrag?: boolean;
  onOpenFile?: ((path: string, options: { pinned: boolean }) => void) | undefined;
  /** Opens the row (or background, `entry === null`) menu at viewport (x, y). */
  onMenu: (entry: TreeEntry | null, x: number, y: number, keyboard: boolean) => void;
  /** Bumps to move focus into the tree (reveal requests, ↓ from the filter). */
  focusNonce: number;
  header?: ReactNode;
}

const TYPE_AHEAD_RESET_MS = 700;
const DRAG_EXPAND_MS = 650;
/** Carries the folder a row dropped here moves into; empty for the workspace root. */
const DROP_DIR = "data-drop-dir";

/** The tree's scroll ground; ringed while a row hovers over it to move into the workspace root. */
function treeGroundStyle(palette: ThemePalette, rootDrop: boolean): CSSProperties {
  return {
    flex: 1,
    minHeight: 0,
    overflowY: "auto",
    padding: 8,
    boxShadow: rootDrop ? `inset 0 0 0 1.5px ${withAlpha(palette.accentFill, 0.55)}` : undefined,
    background: rootDrop ? withAlpha(palette.accent, 0.05) : undefined
  };
}

function rowElement(tree: HTMLElement | null, path: string): HTMLElement | null {
  if (!tree) return null;
  for (const el of tree.querySelectorAll<HTMLElement>('[role="treeitem"]')) {
    if (el.dataset.path === path) return el;
  }
  return null;
}

export function ExplorerTreeView({
  mode,
  tree,
  ops,
  badgeFor,
  changedFolders,
  activePath,
  highlightPath = null,
  activity = NO_FOLDER_ACTIVITY,
  referenceDrag = false,
  onOpenFile,
  onMenu,
  focusNonce,
  header
}: ExplorerTreeViewProps): JSX.Element {
  const palette = paletteFor(mode);
  const treeRef = useRef<HTMLDivElement | null>(null);
  const { rows, selected } = tree;
  const focusPath =
    selected !== null && rows.some((row) => row.path === selected)
      ? selected
      : (rows[0]?.path ?? null);
  const typeAhead = useRef({ text: "", at: 0 });
  const [dropDir, setDropDir] = useState<string | null>(null);
  const dragExpand = useRef<{ path: string; timer: number } | null>(null);
  const focusAfterMove = useRef(false);

  useEffect(() => {
    if (!tree.scrollTarget) return;
    rowElement(treeRef.current, tree.scrollTarget.path)?.scrollIntoView?.({ block: "nearest" });
  }, [tree.scrollTarget, rows]);

  useEffect(() => {
    if (!focusAfterMove.current || focusPath === null) return;
    focusAfterMove.current = false;
    const el = rowElement(treeRef.current, focusPath);
    el?.focus();
    el?.scrollIntoView?.({ block: "nearest" });
  }, [focusPath, rows]);

  useEffect(() => {
    if (focusNonce === 0 || focusPath === null) return;
    rowElement(treeRef.current, focusPath)?.focus();
    // Only a new focus request moves focus.
  }, [focusNonce]);

  const moveTo = (path: string): void => {
    focusAfterMove.current = true;
    tree.select(path);
  };

  const activate = (row: VisibleRow, pinned: boolean): void => {
    if (row.isDirectory) tree.toggle(row.path);
    else onOpenFile?.(row.path, { pinned });
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (event.target instanceof HTMLInputElement) return;
    // The focused row is the source of truth (selection state may lag a render).
    const current =
      (event.target as HTMLElement).closest<HTMLElement>('[role="treeitem"]')?.dataset.path ??
      focusPath;
    const row = rows.find((candidate) => candidate.path === current);
    const mod = event.metaKey || event.ctrlKey;
    if (row && isContextMenuKey(event)) {
      event.preventDefault();
      const rect = rowElement(treeRef.current, row.path)?.getBoundingClientRect();
      onMenu(row, (rect?.left ?? 0) + 16, rect?.bottom ?? 0, true);
      return;
    }
    if (row && (event.key === "Enter" || event.key === " ")) {
      event.preventDefault();
      tree.select(row.path);
      activate(row, event.key === "Enter");
      return;
    }
    if (row && event.key === "F2") {
      event.preventDefault();
      ops.startRename(row);
      return;
    }
    if (row && (event.key === "Delete" || (mod && event.key === "Backspace"))) {
      event.preventDefault();
      ops.requestDelete(row);
      return;
    }
    const action = treeKeyAction(rows, current, event.key);
    if (action.kind !== "none") {
      event.preventDefault();
      if (action.kind === "select") moveTo(action.path);
      else if (action.kind === "expand") tree.expand(action.path);
      else tree.collapse(action.path);
      return;
    }
    if (event.key.length === 1 && !mod && !event.altKey && event.key.trim().length > 0) {
      const now = Date.now();
      const text =
        now - typeAhead.current.at > TYPE_AHEAD_RESET_MS
          ? event.key
          : typeAhead.current.text + event.key;
      typeAhead.current = { text, at: now };
      const match = typeAheadMatch(rows, current, text);
      if (match) {
        event.preventDefault();
        moveTo(match);
      }
    }
  };

  const clearDrag = (): void => {
    setDropDir(null);
    if (dragExpand.current) window.clearTimeout(dragExpand.current.timer);
    dragExpand.current = null;
  };

  /** The composer (or another taker) a held row would become a reference in. */
  const referenceTarget = (event: PointerEvent): string | null =>
    referenceDrag ? (markedUnder(event, FOLDER_REFERENCE_TARGET)?.value ?? null) : null;
  /** The folder a held row would move into under the pointer; null when the move is none. */
  const moveTarget = (source: TreeEntry, event: PointerEvent): string | null => {
    const dir = ops.enabled ? markedUnder(event, DROP_DIR)?.value : undefined;
    return dir !== undefined && moveDestination(source, dir) !== null ? dir : null;
  };

  const press = usePointerDrag<VisibleRow>({
    onMove: (source, event) => {
      if (referenceDrag)
        reportFolderReferenceDrag({ kind: "over", target: referenceTarget(event) });
      const dir = moveTarget(source, event);
      if (dropDir !== dir) setDropDir(dir);
      // Hovering a collapsed folder expands it (spring-loaded folders).
      const path = dir === null ? undefined : markedUnder(event, "data-path")?.value;
      const hovered = rows.find((row) => row.path === path);
      if (!hovered?.isDirectory || hovered.isExpanded) return;
      if (dragExpand.current?.path === hovered.path) return;
      if (dragExpand.current) window.clearTimeout(dragExpand.current.timer);
      dragExpand.current = {
        path: hovered.path,
        timer: window.setTimeout(() => tree.expand(hovered.path), DRAG_EXPAND_MS)
      };
    },
    onDrop: (source, event) => {
      const taker = referenceTarget(event);
      if (taker !== null) {
        return reportFolderReferenceDrag({ kind: "drop", target: taker, path: source.path });
      }
      const dir = moveTarget(source, event);
      if (dir !== null) void ops.move(source, dir);
    },
    onEnd: () => {
      clearDrag();
      if (referenceDrag) reportFolderReferenceDrag({ kind: "over", target: null });
    }
  });

  const edit = ops.edit;
  const rootDrop = dropDir === "";
  return (
    <div
      ref={treeRef}
      role="tree"
      aria-label={uiText("inspector.explorer.tree")}
      tabIndex={rows.length === 0 ? 0 : -1}
      onKeyDown={onKeyDown}
      onContextMenu={(event) => {
        if (event.defaultPrevented) return;
        event.preventDefault();
        onMenu(null, event.clientX, event.clientY, false);
      }}
      {...{ [DROP_DIR]: "" }}
      style={treeGroundStyle(palette, rootDrop)}
    >
      {header}
      {edit && edit.kind !== "rename" && edit.dir === "" ? (
        <ExplorerEditRow key="create-root" mode={mode} ops={ops} depth={0} />
      ) : null}
      {rows.flatMap((row) => {
        const renaming = edit?.kind === "rename" && edit.entry.path === row.path;
        const nodes: JSX.Element[] = [
          renaming ? (
            <ExplorerEditRow key={`rename-${row.path}`} mode={mode} ops={ops} depth={row.depth} />
          ) : (
            <ExplorerRow
              key={row.path}
              mode={mode}
              entry={row}
              depth={row.depth}
              expanded={row.isExpanded}
              badge={badgeFor(row.path)}
              highlighted={row.path === highlightPath}
              live={liveRowMark(activity, row.path, row.isDirectory)}
              selected={row.path === selected}
              active={!row.isDirectory && row.path === activePath}
              dropTarget={row.isDirectory && dropDir === row.path}
              changedBelow={row.isDirectory && changedFolders.has(row.path)}
              rowProps={{
                role: "treeitem",
                "aria-level": row.depth + 1,
                "aria-expanded": row.isDirectory ? row.isExpanded : undefined,
                "aria-selected": row.path === selected,
                "aria-label": row.path,
                "aria-haspopup": "menu",
                "data-path": row.path,
                tabIndex: row.path === focusPath ? 0 : -1,
                title: row.path,
                [DROP_DIR]: row.isDirectory ? row.path : row.parent,
                ...(ops.enabled || referenceDrag ? press(row) : {}),
                // Focus and selection move together (single-select tree).
                onFocus: (event) => {
                  if (event.target === event.currentTarget && row.path !== selected) {
                    tree.select(row.path);
                  }
                },
                onClick: () => {
                  tree.select(row.path);
                  activate(row, false);
                },
                onDoubleClick: () => {
                  if (!row.isDirectory) onOpenFile?.(row.path, { pinned: true });
                },
                onContextMenu: (event) => {
                  event.preventDefault();
                  tree.select(row.path);
                  onMenu(row, event.clientX, event.clientY, false);
                }
              }}
            />
          )
        ];
        if (edit && edit.kind !== "rename" && edit.dir === row.path && row.isExpanded) {
          nodes.push(
            <ExplorerEditRow
              key={`create-${row.path}`}
              mode={mode}
              ops={ops}
              depth={row.depth + 1}
            />
          );
        }
        return nodes;
      })}
    </div>
  );
}
