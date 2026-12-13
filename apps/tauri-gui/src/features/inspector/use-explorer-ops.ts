/**
 * Explorer file operations over the runtime's checkpointed
 * `workspaceFileOperation`: inline create / rename, duplicate, confirmed
 * delete and drag/drop moves. Every successful operation offers Undo
 * (`revertCheckpointFile` on the returned run id) and is announced on the
 * client file-event channel so editor tabs follow renames and deletions.
 */

import { useCallback, useEffect, useState } from "react";
import { uiText } from "../../i18n/ui-text.js";
import type { WorkspaceFileEvents } from "../../domain/workspace-file-events.js";
import { basename, joinPath, parentPath } from "../../domain/workspace-path.js";
import { moveDestination, undoPathOf, validateEntryName, type TreeEntry } from "./explorer-tree.js";
import type { ExplorerTree } from "./use-explorer-tree.js";

export type ExplorerFileOp = "createFile" | "createFolder" | "rename" | "duplicate" | "delete";

export type ExplorerOpOutcome =
  | { ok: true; path: string; runId: string | null; undoPath?: string | undefined }
  | { ok: false; error: string };

export type FileOperation = (
  op: ExplorerFileOp,
  path: string,
  extra?: { newPath?: string; content?: string }
) => Promise<ExplorerOpOutcome>;

export type InlineEdit =
  | { kind: "createFile" | "createFolder"; dir: string }
  | { kind: "rename"; entry: TreeEntry };

export interface UndoOffer {
  message: string;
  runId: string;
  /** Path handed to `revertCheckpointFile` (`undoPathOf` the operation). */
  path: string;
  /** What the undo means for open editors. */
  revert: { kind: "renamed"; from: string; to: string } | { kind: "deleted"; path: string } | null;
}

const UNDO_VISIBLE_MS = 10_000;

type OpSuccess = Extract<ExplorerOpOutcome, { ok: true }>;
type UndoDraft = Omit<UndoOffer, "runId" | "path">;

/** The Undo offer for a finished operation; none without a checkpoint run or an undo handler. */
function undoOffer(offer: UndoDraft, result: OpSuccess, canUndo: boolean): UndoOffer | null {
  return result.runId && canUndo
    ? { ...offer, runId: result.runId, path: undoPathOf(result) }
    : null;
}

export function useExplorerOps(input: {
  tree: ExplorerTree;
  fileOperation?: FileOperation | undefined;
  onUndoOperation?: ((runId: string, path: string) => Promise<boolean>) | undefined;
  fileEvents?: WorkspaceFileEvents | undefined;
  onOpenFile?: ((path: string, options: { pinned: boolean }) => void) | undefined;
}) {
  const { tree, fileOperation, onUndoOperation, fileEvents, onOpenFile } = input;
  const [edit, setEdit] = useState<InlineEdit | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<TreeEntry | null>(null);
  const [undo, setUndo] = useState<UndoOffer | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!undo) return;
    const timer = window.setTimeout(() => setUndo(null), UNDO_VISIBLE_MS);
    return () => window.clearTimeout(timer);
  }, [undo]);

  const siblingsOf = useCallback(
    (dir: string): string[] => (tree.cache.get(dir)?.entries ?? []).map((entry) => entry.name),
    [tree.cache]
  );

  const run = useCallback(
    async (
      op: ExplorerFileOp,
      path: string,
      extra?: { newPath?: string; content?: string }
    ): Promise<ExplorerOpOutcome> => {
      if (!fileOperation) return { ok: false, error: uiText("inspector.explorer.opsUnavailable") };
      setError(null);
      const result = await fileOperation(op, path, extra);
      if (!result.ok) setError(result.error);
      return result;
    },
    [fileOperation]
  );

  const offerUndo = (offer: UndoDraft, result: OpSuccess): void =>
    setUndo(undoOffer(offer, result, onUndoOperation !== undefined));

  const startCreate = useCallback(
    (kind: "createFile" | "createFolder", dir: string): void => {
      if (!fileOperation) return;
      if (dir.length > 0) tree.expand(dir);
      setEditError(null);
      setEdit({ kind, dir });
    },
    [fileOperation, tree]
  );

  const startRename = useCallback(
    (entry: TreeEntry): void => {
      if (!fileOperation) return;
      setEditError(null);
      setEdit({ kind: "rename", entry });
    },
    [fileOperation]
  );

  const cancelEdit = useCallback((): void => {
    setEdit(null);
    setEditError(null);
  }, []);

  const validate = useCallback(
    (name: string): string | null => {
      if (!edit) return null;
      if (edit.kind === "rename") {
        return validateEntryName(name, {
          siblings: siblingsOf(parentPath(edit.entry.path)),
          currentName: edit.entry.name
        });
      }
      return validateEntryName(name, { siblings: siblingsOf(edit.dir) });
    },
    [edit, siblingsOf]
  );

  /** Enter / blur. Returns false while the name is invalid (the row stays open). */
  const commitEdit = useCallback(
    async (raw: string): Promise<boolean> => {
      if (!edit) return true;
      const name = raw.trim();
      if (edit.kind === "rename" && name === edit.entry.name) {
        cancelEdit();
        return true;
      }
      const problem = validate(name);
      if (problem) {
        setEditError(problem);
        return false;
      }
      setEdit(null);
      setEditError(null);
      if (edit.kind === "rename") {
        const from = edit.entry.path;
        const to = joinPath(parentPath(from), name);
        const result = await run("rename", from, { newPath: to });
        if (!result.ok) return true;
        fileEvents?.emit({ kind: "renamed", from, to: result.path });
        tree.followRename(from, result.path);
        tree.refresh([parentPath(from), parentPath(result.path)]);
        offerUndo(
          {
            message: uiText("inspector.explorer.renamed", { name: basename(from) }),
            revert: { kind: "renamed", from: result.path, to: from }
          },
          result
        );
        return true;
      }
      const path = joinPath(edit.dir, name);
      const result = await run(edit.kind, path, edit.kind === "createFile" ? { content: "" } : {});
      if (!result.ok) return true;
      fileEvents?.emit({
        kind: "created",
        path: result.path,
        isDirectory: edit.kind === "createFolder"
      });
      await tree.reveal(result.path);
      tree.refresh([parentPath(result.path)]);
      if (edit.kind === "createFile") onOpenFile?.(result.path, { pinned: true });
      offerUndo(
        {
          message: uiText("inspector.explorer.created", { name: basename(result.path) }),
          revert: { kind: "deleted", path: result.path }
        },
        result
      );
      return true;
    },
    [edit, validate, cancelEdit, run, fileEvents, tree, onOpenFile]
  );

  const duplicate = useCallback(
    async (path: string): Promise<void> => {
      const result = await run("duplicate", path);
      if (!result.ok) return;
      tree.refresh([parentPath(path)]);
      tree.select(result.path, true);
      offerUndo(
        {
          message: uiText("inspector.explorer.duplicated", { name: basename(path) }),
          revert: { kind: "deleted", path: result.path }
        },
        result
      );
    },
    [run, tree]
  );

  const confirmDeleteNow = useCallback(async (): Promise<void> => {
    const target = confirmDelete;
    setConfirmDelete(null);
    if (!target) return;
    const result = await run("delete", target.path);
    if (!result.ok) return;
    fileEvents?.emit({ kind: "deleted", path: target.path });
    tree.refresh([parentPath(target.path)]);
    tree.select(parentPath(target.path) || null);
    offerUndo(
      {
        message: uiText("inspector.explorer.deleted", { name: target.name }),
        revert: null
      },
      result
    );
  }, [confirmDelete, run, fileEvents, tree]);

  const move = useCallback(
    async (source: TreeEntry, targetDir: string): Promise<void> => {
      const destination = moveDestination(source, targetDir);
      if (!destination) return;
      if (siblingsOf(targetDir).some((name) => name.toLowerCase() === source.name.toLowerCase())) {
        setError(
          targetDir
            ? uiText("inspector.explorer.moveExists", { name: source.name, folder: targetDir })
            : uiText("inspector.explorer.moveExistsRoot", { name: source.name })
        );
        return;
      }
      const result = await run("rename", source.path, { newPath: destination });
      if (!result.ok) return;
      fileEvents?.emit({ kind: "renamed", from: source.path, to: result.path });
      if (targetDir.length > 0) tree.expand(targetDir);
      tree.followRename(source.path, result.path);
      tree.refresh([parentPath(source.path), targetDir]);
      offerUndo(
        {
          message: uiText("inspector.explorer.moved", { name: source.name }),
          revert: { kind: "renamed", from: result.path, to: source.path }
        },
        result
      );
    },
    [run, fileEvents, tree, siblingsOf]
  );

  const undoLast = useCallback(async (): Promise<void> => {
    const offer = undo;
    setUndo(null);
    if (!offer || !onUndoOperation) return;
    const ok = await onUndoOperation(offer.runId, offer.path);
    if (!ok) {
      setError(uiText("inspector.explorer.undoFailed"));
      return;
    }
    if (offer.revert) fileEvents?.emit(offer.revert);
    if (offer.revert?.kind === "renamed") tree.followRename(offer.revert.from, offer.revert.to);
    tree.refresh();
  }, [undo, onUndoOperation, fileEvents, tree]);

  return {
    enabled: Boolean(fileOperation),
    edit,
    editError,
    validate,
    setEditError,
    confirmDelete,
    undo,
    error,
    dismissError: () => setError(null),
    dismissUndo: () => setUndo(null),
    startCreate,
    startRename,
    cancelEdit,
    commitEdit,
    duplicate,
    requestDelete: (entry: TreeEntry) => (fileOperation ? setConfirmDelete(entry) : undefined),
    cancelDelete: () => setConfirmDelete(null),
    confirmDeleteNow,
    move,
    undoLast
  };
}

export type ExplorerOps = ReturnType<typeof useExplorerOps>;
