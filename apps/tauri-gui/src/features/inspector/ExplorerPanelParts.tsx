/**
 * Pieces of `ExplorerPanel`: the header for either profile, the context menu
 * host, the reveal effects and the row decorations. Each takes what it uses.
 */

import { useCallback, useEffect, useMemo, type JSX } from "react";
import { uiText } from "../../i18n/ui-text.js";
import { ContextMenu } from "../../ui/primitives/Menu.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { mentionInComposer } from "./composer-mention.js";
import { explorerContextMenuEntries } from "./explorer-context-menu.js";
import { folderMarkBadge, gitBadge, type RowBadge } from "./explorer-model.js";
import { changedFolders, inheritedGitStatus, type TreeEntry } from "./explorer-tree.js";
import { ExplorerHeader, WorkingFolderHeader } from "./ExplorerChrome.js";
import type { ExplorerFolderProfile } from "./ExplorerPanel.js";
import type { ExplorerOps } from "./use-explorer-ops.js";
import type { ExplorerTree } from "./use-explorer-tree.js";

export interface MenuState {
  entry: TreeEntry | null;
  x: number;
  y: number;
  keyboard: boolean;
}

function copyText(text: string): void {
  void navigator.clipboard?.writeText(text).catch(() => undefined);
}

/** The working-folder header for a chat's folder, the workspace header otherwise. */
export function ExplorerTopBar(props: {
  mode: ThemeMode;
  folder: ExplorerFolderProfile | undefined;
  workspaceRoot: string | null;
  workspaceName: string;
  readOnly: boolean;
  canEdit: boolean;
  onNew: (kind: "createFile" | "createFolder") => void;
  onRefreshTree: () => void;
  onCollapseAll: () => void;
}): JSX.Element {
  const { mode, folder, workspaceRoot, workspaceName, onRefreshTree } = props;
  if (folder && workspaceRoot) {
    return (
      <WorkingFolderHeader
        mode={mode}
        name={workspaceName}
        path={workspaceRoot}
        readOnly={props.readOnly}
        changedCount={folder.changedCount}
        onChangeFolder={folder.onChangeFolder}
        onRefresh={() => {
          onRefreshTree();
          folder.onRefresh();
        }}
        onCollapseAll={props.onCollapseAll}
      />
    );
  }
  return (
    <ExplorerHeader
      mode={mode}
      workspaceName={workspaceName}
      canEdit={props.canEdit}
      onNewFile={() => props.onNew("createFile")}
      onNewFolder={() => props.onNew("createFolder")}
      onRefresh={onRefreshTree}
      onCollapseAll={props.onCollapseAll}
    />
  );
}

/** Row badges (git status or the folder's chat marks) and the changed-folder roll-up. */
export function useExplorerDecorations(
  folder: ExplorerFolderProfile | undefined,
  gitStatus: Readonly<Record<string, string>>
): { badgeFor: (path: string) => RowBadge | null; changed: ReadonlySet<string> } {
  const marks = folder?.marks;
  const changed = useMemo(
    () => folder?.changedDirs ?? changedFolders(gitStatus),
    [folder?.changedDirs, gitStatus]
  );
  const badgeFor = useCallback(
    (path: string): RowBadge | null => {
      if (marks) {
        const mark = marks.get(path);
        return mark ? folderMarkBadge(mark) : null;
      }
      const status = inheritedGitStatus(path, gitStatus);
      return status ? gitBadge(status) : null;
    },
    [marks, gitStatus]
  );
  return { badgeFor, changed };
}

/** Reveals the editor's file, an explicit request and a fresh working-folder change in the tree. */
export function useExplorerReveals(input: {
  reveal: ExplorerTree["reveal"];
  activePath: string | null;
  revealRequest: { path: string; nonce: number } | null;
  fresh: { path: string; nonce: number } | null;
  clearFilter: () => void;
  focusTree: () => void;
}): void {
  const { reveal, activePath, revealRequest, fresh, clearFilter, focusTree } = input;
  // Auto-reveal the editor's file (VS Code `explorer.autoReveal`), without focus.
  useEffect(() => {
    if (activePath) void reveal(activePath);
  }, [activePath, reveal]);

  useEffect(() => {
    if (!revealRequest) return;
    clearFilter();
    void reveal(revealRequest.path).then(focusTree);
  }, [revealRequest, reveal, clearFilter, focusTree]);

  useEffect(() => {
    if (!fresh) return;
    clearFilter();
    void reveal(fresh.path);
  }, [fresh, reveal, clearFilter]);
}

export function ExplorerMenu(props: {
  mode: ThemeMode;
  menu: MenuState;
  workspaceRoot: string;
  revealLabel: string;
  isFolder: boolean;
  readOnly: boolean;
  ops: ExplorerOps;
  onOpenFile: ((path: string, options: { pinned: boolean }) => void) | undefined;
  onOpenExternal: ((absolutePath: string) => void) | undefined;
  onReveal: ((absolutePath: string) => void) | undefined;
  openInDesign: ((seedPage: string) => void) | undefined;
  openInCanvas: ((absolutePath: string) => void) | undefined;
  beginCreate: (kind: "createFile" | "createFolder", dir: string) => void;
  beginRename: (entry: TreeEntry) => void;
  onClose: () => void;
}): JSX.Element {
  const { menu, ops, onOpenFile, beginCreate, beginRename } = props;
  const target = menu.entry ?? { path: "", isDirectory: true };
  return (
    <ContextMenu
      mode={props.mode}
      label={
        menu.entry
          ? uiText("inspector.explorer.entryActions", { name: menu.entry.name })
          : uiText("inspector.explorer.workspaceActions")
      }
      x={menu.x}
      y={menu.y}
      initialFocus={menu.keyboard ? "first" : "none"}
      onClose={props.onClose}
      entries={explorerContextMenuEntries(target, props.workspaceRoot, props.revealLabel, {
        open: onOpenFile ? (path) => onOpenFile(path, { pinned: true }) : undefined,
        ...(props.openInDesign && !props.isFolder ? { openInDesign: props.openInDesign } : {}),
        ...(props.openInCanvas && !props.isFolder ? { openInCanvas: props.openInCanvas } : {}),
        openExternal: props.onOpenExternal,
        // A path of the workspace; the working folder's files are not the chat's `@` paths.
        ...(props.isFolder ? {} : { mention: (path: string) => void mentionInComposer(path) }),
        openIsExternal: props.isFolder,
        workingFolder: props.isFolder,
        readOnly: props.readOnly,
        reveal: props.onReveal,
        copy: copyText,
        ...(ops.enabled
          ? {
              newFile: (dir: string) => beginCreate("createFile", dir),
              newFolder: (dir: string) => beginCreate("createFolder", dir),
              rename: () => menu.entry && beginRename(menu.entry),
              duplicate: (path: string) => void ops.duplicate(path),
              delete: () => menu.entry && ops.requestDelete(menu.entry)
            }
          : {})
      })}
    />
  );
}
