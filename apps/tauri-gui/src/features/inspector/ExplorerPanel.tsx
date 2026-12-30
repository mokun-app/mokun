/**
 * Inspector Files tab — layout replica of `InspectorFilesPanel.swift`
 * ("Explorer" header with workspace name + project-map summary, 30 pt filter
 * field, hairline, workspace tree) grown to the
 * VS Code explorer: New File / New Folder / Refresh / Collapse All, inline
 * create + rename, confirmed + undoable delete, duplicate, drag/drop moves,
 * git-tinted names with changed-folder dots, runtime fuzzy filter, live
 * refresh on `workspaceFilesRevision`, and auto-reveal of the editor's file.
 * The explorer is the app's single file tree; the editor has none. A chat's
 * attached working folder is the same tree with a `folder` profile: its own
 * header, "new" / "changed" marks from what this chat did there, no project
 * map, git or editor, and file operations only while the grant is writable.
 */

import { Divider } from "../../ui/primitives/Divider.js";
import { useCallback, useState, type JSX, type ReactNode } from "react";
import type { FolderMark } from "../../domain/working-folder.js";
import type { FolderActivity } from "../../domain/working-folder-activity.js";
import { folderDisplayName } from "../../domain/working-folder.js";
import { uiText } from "../../i18n/ui-text.js";
import type { WorkspaceFileEvents } from "../../domain/workspace-file-events.js";
import { type ThemeMode } from "../../ui/theme/tokens.js";
import { createTargetDir, type TreeEntry } from "./explorer-tree.js";
import { ExplorerFilterField, ExplorerNotice } from "./ExplorerChrome.js";
import {
  ExplorerMenu,
  ExplorerTopBar,
  useExplorerDecorations,
  useExplorerReveals,
  type MenuState
} from "./ExplorerPanelParts.js";
import {
  ExplorerSearchResults,
  useExplorerSearch,
  type SearchFiles
} from "./ExplorerSearchResults.js";
import {
  ExplorerSearchScopePicker,
  ExplorerTextResults,
  useWorkspaceTextSearch,
  type ExplorerSearchScope,
  type SearchText
} from "./ExplorerTextResults.js";
import { ExplorerDeleteDialog } from "./ExplorerDeleteDialog.js";
import { explorerStatus, explorerStatusCopy } from "./explorer-status.js";
import { ExplorerTreeView } from "./ExplorerTreeView.js";
import { EmptyState } from "../../ui/primitives/EmptyState.js";
import { useExplorerOps, type FileOperation } from "./use-explorer-ops.js";
import { useExplorerTree, type ListDir } from "./use-explorer-tree.js";

/** A chat's working folder as the explorer's root (`WorkingFolderPanel` builds it). */
export interface ExplorerFolderProfile {
  access: "read" | "write";
  /** "new" / "changed" by folder-relative path (what this chat did there). */
  marks: ReadonlyMap<string, FolderMark>;
  /** Folders with a mark somewhere below (the roll-up dot). */
  changedDirs: ReadonlySet<string>;
  changedCount: number;
  /** A change that just appeared: the tree expands to it, selects it and scrolls it into view. */
  fresh: { path: string; nonce: number } | null;
  /** The row flashing after `fresh`. */
  highlightPath: string | null;
  /** The file Mokun reads or writes right now, and the folders above it. */
  activity: FolderActivity;
  onChangeFolder: () => void;
  /** Re-reads the folder's status next to the tree's own refresh. */
  onRefresh: () => void;
}

export interface ExplorerPanelProps {
  mode: ThemeMode;
  /** The checked-out branch above the filter, with a worktree's actions. */
  branchRow?: ReactNode | undefined;
  workspaceRoot: string | null;
  listDir: ListDir;
  /** Runtime fuzzy file search (`searchWorkspaceFiles`). */
  searchFiles: SearchFiles;
  /** Runtime search in the files' text (`searchWorkspaceText`). */
  searchText?: SearchText | undefined;
  /** Porcelain status by workspace-relative path (from the git plane). */
  gitStatus: Readonly<Record<string, string>>;
  /** Present: `workspaceRoot` is the chat's working folder, not the code workspace. */
  folder?: ExplorerFolderProfile | undefined;
  /** Opens a file in the editor; `pinned: false` = preview tab. */
  onOpenFile?:
    ((path: string, options: { pinned: boolean; reveal?: { line: number } }) => void) | undefined;
  /** Opens an absolute path with the OS default app (Rust containment-validated). */
  onOpenExternal?: ((absolutePath: string) => void) | undefined;
  /** Reveals an absolute path in the OS file manager (Rust containment-validated). */
  onReveal?: ((absolutePath: string) => void) | undefined;
  /** Capability-plane `revealInFileManagerLabel`. */
  revealLabel?: string | undefined;
  /** Code workspace only: pins an HTML page (absolute path) in the Canvas, the one design viewer. */
  onOpenInCanvas?: ((absolutePath: string) => void) | undefined;
  /** Code workspace only: asks the Open in Design dialog for an HTML page (its workspace-relative `/` path). */
  onOpenInDesign?: ((seedPage: string) => void) | undefined;
  /** Runtime `workspaceFilesRevision` (live refresh). */
  filesRevision?: number;
  /** Checkpointed `workspaceFileOperation`; absent = read-only explorer. */
  fileOperation?: FileOperation | undefined;
  /** Undo = `revertCheckpointFile(runId, path)`. */
  onUndoOperation?: ((runId: string, path: string) => Promise<boolean>) | undefined;
  fileEvents?: WorkspaceFileEvents | undefined;
  /** File shown in the editor (highlighted + auto-revealed). */
  activePath?: string | null;
  /** Explicit reveal (editor breadcrumb / tab menu): expand, select, focus. */
  revealRequest?: { path: string; nonce: number } | null;
}

/** What the filter field finds: file names, or lines inside the files. */
function useExplorerFind(
  filter: string,
  io: Pick<ExplorerPanelProps, "searchFiles" | "searchText"> & { filesRevision: number }
) {
  const [scope, setScope] = useState<ExplorerSearchScope>("names");
  const inContents = scope === "contents";
  const query = filter.trim();
  const search = useExplorerSearch(inContents ? "" : query, io.searchFiles, io.filesRevision);
  const text = useWorkspaceTextSearch(inContents ? query : "", io.searchText, io.filesRevision);
  return {
    scope,
    setScope: io.searchText ? setScope : null,
    inContents,
    query,
    search,
    text
  };
}

function ExplorerFilterBar({
  mode,
  id,
  filter,
  onFilter,
  find,
  onEnterResults,
  onOpenFile
}: Pick<ExplorerPanelProps, "mode" | "onOpenFile"> & {
  id: string;
  filter: string;
  onFilter: (text: string) => void;
  find: ReturnType<typeof useExplorerFind>;
  onEnterResults: () => void;
}): JSX.Element {
  const first = find.search.results?.[0];
  return (
    <>
      <ExplorerFilterField
        mode={mode}
        id={id}
        prompt={uiText(find.inContents ? "textSearch.prompt" : "inspector.files.filter")}
        value={filter}
        onChange={onFilter}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" && first) {
            event.preventDefault();
            onEnterResults();
          } else if (event.key === "Enter" && first) {
            event.preventDefault();
            onOpenFile?.(first.path, { pinned: true });
          } else if (event.key === "Escape" && filter.length > 0) {
            event.preventDefault();
            event.stopPropagation();
            onFilter("");
          }
        }}
      />
      {find.setScope ? (
        <ExplorerSearchScopePicker
          mode={mode}
          scope={find.scope}
          onChange={(scope) => {
            find.setScope?.(scope);
            document.getElementById(id)?.focus();
          }}
        />
      ) : null}
    </>
  );
}

/** The last file operation, with its way back. */
function UndoNotice({ mode, ops }: { mode: ThemeMode; ops: ReturnType<typeof useExplorerOps> }) {
  if (!ops.undo) return null;
  return (
    <ExplorerNotice
      mode={mode}
      tone="info"
      action={{ label: uiText("inspector.explorer.undo"), onSelect: () => void ops.undoLast() }}
      onDismiss={ops.dismissUndo}
    >
      {ops.undo.message}
    </ExplorerNotice>
  );
}

export function ExplorerPanel({
  mode,
  branchRow,
  workspaceRoot,
  listDir,
  searchFiles,
  searchText,
  gitStatus,
  folder,
  onOpenFile,
  onOpenExternal,
  onReveal,
  revealLabel = uiText("inspector.artifact.reveal"),
  onOpenInDesign,
  onOpenInCanvas,
  filesRevision = 0,
  fileOperation,
  onUndoOperation,
  fileEvents,
  activePath = null,
  revealRequest = null
}: ExplorerPanelProps): JSX.Element {
  const tree = useExplorerTree({
    workspaceRoot,
    rootKind: folder ? "working-folder" : "workspace",
    listDir,
    filesRevision
  });
  const readOnly = folder !== undefined && folder.access !== "write";
  const ops = useExplorerOps({
    tree,
    fileOperation: readOnly ? undefined : fileOperation,
    onUndoOperation,
    fileEvents,
    onOpenFile
  });
  const [filter, setFilter] = useState("");
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [treeFocus, setTreeFocus] = useState(0);
  const [resultsFocus, setResultsFocus] = useState(0);
  const find = useExplorerFind(filter, { searchFiles, searchText, filesRevision });
  const { query, inContents, search, text } = find;
  const filterInputId = "explorer-filter";

  const clearFilter = useCallback(() => setFilter(""), []);
  const focusTree = useCallback(() => setTreeFocus((value) => value + 1), []);
  useExplorerReveals({
    reveal: tree.reveal,
    activePath,
    revealRequest,
    fresh: folder?.fresh ?? null,
    clearFilter,
    focusTree
  });
  const { badgeFor, changed } = useExplorerDecorations(folder, gitStatus);
  const workspaceName = workspaceRoot
    ? folderDisplayName(workspaceRoot)
    : uiText("inspector.explorer.noFolder");
  const selectedEntry = tree.rows.find((row) => row.path === tree.selected) ?? null;

  const openMenu = useCallback(
    (entry: TreeEntry | null, x: number, y: number, keyboard: boolean) =>
      setMenu({ entry, x, y, keyboard }),
    []
  );

  const beginRename = (entry: TreeEntry): void => {
    if (filter.trim().length === 0) {
      ops.startRename(entry);
      return;
    }
    setFilter("");
    void tree.reveal(entry.path).then(() => ops.startRename(entry));
  };

  const beginCreate = (kind: "createFile" | "createFolder", dir: string): void => {
    setFilter("");
    ops.startCreate(kind, dir);
  };

  const status = explorerStatus({
    hasRoot: Boolean(workspaceRoot),
    query: inContents ? "" : query,
    results: search.results,
    searchFailed: search.failed,
    root: tree.cache.get("")
  });
  const statusCopy = status ? explorerStatusCopy(status) : null;

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 0 }}>
      <ExplorerTopBar
        mode={mode}
        folder={folder}
        workspaceRoot={workspaceRoot}
        workspaceName={workspaceName}
        readOnly={readOnly}
        canEdit={ops.enabled && Boolean(workspaceRoot)}
        onNew={(kind) => beginCreate(kind, createTargetDir(selectedEntry))}
        onRefreshTree={tree.refresh}
        onCollapseAll={tree.collapseAll}
      />
      {branchRow}
      <ExplorerFilterBar
        mode={mode}
        id={filterInputId}
        filter={filter}
        onFilter={setFilter}
        find={find}
        onEnterResults={() => setResultsFocus((value) => value + 1)}
        onOpenFile={onOpenFile}
      />
      <Divider mode={mode} strength="section" />
      {ops.error ? (
        <ExplorerNotice mode={mode} tone="danger" onDismiss={ops.dismissError}>
          {ops.error}
        </ExplorerNotice>
      ) : null}

      {statusCopy ? (
        <EmptyState mode={mode} {...statusCopy} />
      ) : inContents && query.length > 0 ? (
        <ExplorerTextResults
          mode={mode}
          found={text}
          onOpen={(path, line) => onOpenFile?.(path, { pinned: true, reveal: { line } })}
        />
      ) : query.length > 0 ? (
        <ExplorerSearchResults
          mode={mode}
          results={search.results ?? []}
          badgeFor={badgeFor}
          activePath={activePath}
          focusNonce={resultsFocus}
          onOpenFile={onOpenFile}
          onMenu={openMenu}
          onExitTop={() => document.getElementById(filterInputId)?.focus()}
        />
      ) : (
        <ExplorerTreeView
          mode={mode}
          tree={tree}
          ops={ops}
          badgeFor={badgeFor}
          changedFolders={changed}
          activePath={activePath}
          highlightPath={folder?.highlightPath ?? null}
          {...(folder ? { activity: folder.activity, referenceDrag: true } : {})}
          onOpenFile={onOpenFile}
          onMenu={openMenu}
          focusNonce={treeFocus}
        />
      )}

      <UndoNotice mode={mode} ops={ops} />
      {menu && workspaceRoot ? (
        <ExplorerMenu
          mode={mode}
          menu={menu}
          workspaceRoot={workspaceRoot}
          revealLabel={revealLabel}
          isFolder={folder !== undefined}
          readOnly={readOnly}
          ops={ops}
          onOpenFile={onOpenFile}
          onOpenExternal={onOpenExternal}
          onReveal={onReveal}
          openInDesign={onOpenInDesign}
          openInCanvas={onOpenInCanvas}
          beginCreate={beginCreate}
          beginRename={beginRename}
          onClose={() => setMenu(null)}
        />
      ) : null}
      {ops.confirmDelete ? (
        <ExplorerDeleteDialog
          mode={mode}
          target={ops.confirmDelete}
          onCancel={ops.cancelDelete}
          onConfirm={() => void ops.confirmDeleteNow()}
        />
      ) : null}
    </div>
  );
}
