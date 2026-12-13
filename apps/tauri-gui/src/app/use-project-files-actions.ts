/**
 * What the files list of a project does with a file, and the two stores it shows beside the listing:
 * Keep (a chat's file moves into the project), Always in context, Delete with its Undo, the
 * recently-deleted store, adding files from the picker or a drop, and the one-time clean-up of
 * copies older keeps left (`mergeChatLibraryCopies`). The runtime decides every step; each action
 * is one call (Keep and Always in context are two, in that order), the list re-reads afterwards.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import type { ChatStore } from "../application/chat-store.js";
import { showToast } from "../application/toast-store.js";
import { isRecord } from "../domain/is-record.js";
import { readDeletedFiles, type DeletedFile } from "../features/library/deleted-files-model.js";
import type { LibraryEntry } from "../features/library/library-model.js";
import { libraryFileName } from "../features/library/library-model.js";
import { uiText } from "../i18n/ui-text.js";
import type { LibraryAddOutcome, ProjectGrantActions } from "./project-grant-actions.js";

/** What the files list calls; every member is stable per project. */
export interface ProjectFilesActions {
  /** The ref or id of a change in flight: the others wait. */
  pending: string | null;
  /** The project's recently-deleted store, newest first (a single project's list only). */
  deleted: DeletedFile[];
  /** Copies of older keeps that differ from their chat's version and were left as they are. */
  differingCopies: number;
  adding: boolean;
  onKeep: (entry: LibraryEntry) => void;
  onKeepAndContext: (entry: LibraryEntry) => void;
  onSetInContext: (entry: LibraryEntry, inContext: boolean) => void;
  /** Deletes the kept file through `sessionId`, a chat of its project. */
  onDelete: (entry: LibraryEntry, sessionId: string) => Promise<void>;
  onRestore: (file: DeletedFile) => void;
  onPurge: (file: DeletedFile) => Promise<void>;
  /** Present on a project's home with the native bridge. */
  onAddFiles?: (() => void) | undefined;
  onDropGrants?: ((grants: ReadonlyArray<{ grantId: string; name: string }>) => void) | undefined;
}

export interface ProjectFilesActionsInput {
  chatStore: ChatStore;
  /** The project whose files are listed (a home); null on the all-projects Library page. */
  projectId: string | null;
  /** Projects whose older copies get merged once when the list opens. */
  mergeProjectIds: readonly string[];
  active: boolean;
  ready: boolean;
  filesRevision: number;
  reload: () => Promise<void>;
  grants?: ProjectGrantActions | undefined;
}

/** What `mergeChatLibraryCopies` said per project, kept for the app run: it asks once per project. */
const mergedDiffering = new Map<string, number>();

type ToastKey =
  | "library.toast.kept"
  | "library.toast.keptAndContext"
  | "library.toast.addedContext"
  | "library.toast.removedContext";

type Outcome = { kind: string; result?: unknown; message?: string };

function resultOf(outcome: Outcome): Record<string, unknown> | null {
  return outcome.kind === "ok" && isRecord(outcome.result) ? outcome.result : null;
}

/** The runtime's refusal text of a `{ success, error }` answer; null on success. */
function refusal(outcome: Outcome, fallback: string): string | null {
  if (outcome.kind !== "ok") return outcome.message ?? fallback;
  const result = resultOf(outcome);
  if (result?.success === true) return null;
  return typeof result?.error === "string" && result.error ? result.error : fallback;
}

/** The one line the person reads about what an add refused; null when nothing was. */
export function addRefusalLine(outcome: LibraryAddOutcome): string | null {
  const [first] = outcome.refusals;
  if (!first) return null;
  return outcome.refusals.length === 1
    ? uiText("library.addRefusedOne", { name: first.name, reason: first.reason })
    : uiText("library.addRefusedMany", { reason: first.reason });
}

/** Keeps the chat's file (moves its unit into the project): the new ref, or the refusal. */
async function keepFile(
  store: ChatStore,
  entry: LibraryEntry
): Promise<{ path: string } | { error: string }> {
  const outcome = await store.executeRaw("promoteChatArtifact", {
    sessionId: entry.sessionId,
    path: entry.path
  });
  const error = refusal(outcome, uiText("library.keepFailed"));
  const path = resultOf(outcome)?.path;
  return error === null && typeof path === "string" ? { path } : { error: error ?? "" };
}

/** Marks a kept file In context or takes it out; an older document copy is removed by its stored path. */
async function setFileContext(
  store: ChatStore,
  entry: LibraryEntry,
  ref: string,
  inContext: boolean
): Promise<string | null> {
  const outcome =
    entry.area === "document"
      ? await store.executeRaw("removeChatProjectDocument", {
          id: entry.projectId,
          storedPath: entry.path
        })
      : await store.executeRaw("setChatProjectFileInContext", {
          id: entry.projectId,
          ref,
          inContext
        });
  return refusal(outcome, uiText("library.contextFailed"));
}

/** The project's recently-deleted store, re-read when the files change. */
function useDeletedFiles(input: ProjectFilesActionsInput): {
  deleted: DeletedFile[];
  reloadDeleted: () => Promise<void>;
} {
  const { chatStore, projectId, active, ready, filesRevision } = input;
  const [deleted, setDeleted] = useState<DeletedFile[]>([]);
  const reloadDeleted = useCallback(async (): Promise<void> => {
    if (!projectId) return setDeleted([]);
    const outcome = await chatStore.executeRaw("listDeletedProjectFiles", { projectId });
    const read = outcome.kind === "ok" ? readDeletedFiles(outcome.result) : null;
    if (read) setDeleted(read);
  }, [chatStore, projectId]);
  useEffect(() => {
    if (active && ready) void reloadDeleted();
  }, [active, ready, reloadDeleted, filesRevision]);
  return { deleted, reloadDeleted };
}

/** Merges the identical chat / project copies of earlier keeps once per project; counts the ones that differ. */
function useOlderCopies(input: ProjectFilesActionsInput): number {
  const { chatStore, active, ready } = input;
  const [differing, setDiffering] = useState(0);
  const reload = useRef(input.reload);
  reload.current = input.reload;
  const mergeKey = input.mergeProjectIds.join(",");
  useEffect(() => {
    if (!active || !ready) return;
    const ids = mergeKey ? mergeKey.split(",") : [];
    void (async () => {
      let merged = 0;
      for (const id of ids.filter((entry) => !mergedDiffering.has(entry))) {
        const result = resultOf(
          await chatStore.executeRaw("mergeChatLibraryCopies", { projectId: id })
        );
        if (result?.success !== true) continue; // asked again at the next open
        mergedDiffering.set(id, Array.isArray(result.differing) ? result.differing.length : 0);
        merged += typeof result.merged === "number" ? result.merged : 0;
      }
      setDiffering(ids.reduce((sum, id) => sum + (mergedDiffering.get(id) ?? 0), 0));
      if (merged > 0) void reload.current();
    })();
  }, [active, ready, chatStore, mergeKey]);
  return differing;
}

export function useProjectFilesActions(input: ProjectFilesActionsInput): ProjectFilesActions {
  const { chatStore, projectId } = input;
  const { deleted, reloadDeleted } = useDeletedFiles(input);
  const differingCopies = useOlderCopies(input);
  const [pending, setPending] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const latest = useRef(input);
  latest.current = input;
  const busy = useRef(false);

  /** One change at a time; its refusal is the runtime's own text. */
  const run = useCallback(
    async (ref: string, change: () => Promise<string | null>): Promise<boolean> => {
      if (busy.current) return false;
      busy.current = true;
      setPending(ref);
      try {
        const failure = await change();
        if (failure) showToast(failure, { isError: true });
        return failure === null;
      } finally {
        busy.current = false;
        setPending(null);
        await Promise.all([latest.current.reload(), reloadDeleted()]);
      }
    },
    [reloadDeleted]
  );

  const restore = useCallback(
    (id: string, project: string): Promise<boolean> =>
      run(id, async () => {
        const outcome = await chatStore.executeRaw("restoreDeletedProjectFile", {
          projectId: project,
          id
        });
        const failure = refusal(outcome, uiText("library.restoreFailed"));
        if (failure) return failure;
        const result = resultOf(outcome);
        const name = typeof result?.path === "string" ? (result.path.split("/").pop() ?? "") : "";
        showToast(
          result?.renamed === true
            ? uiText("library.toast.restoredRenamed", { name })
            : uiText("library.toast.restored"),
          { isError: false }
        );
        return null;
      }),
    [chatStore, run]
  );

  const add = useCallback(
    async (pick: (project: string) => Promise<LibraryAddOutcome | null>): Promise<void> => {
      if (!projectId || busy.current) return;
      setAdding(true);
      try {
        const outcome = await pick(projectId);
        if (!outcome) return;
        if (outcome.added > 0) showToast(uiText("library.toast.added"), { isError: false });
        const line = addRefusalLine(outcome);
        if (line) showToast(line, { isError: true });
        await latest.current.reload();
      } finally {
        setAdding(false);
      }
    },
    [projectId]
  );

  const notify = (key: ToastKey): null => {
    showToast(uiText(key), { isError: false });
    return null;
  };
  const grants = input.grants;
  return {
    pending,
    deleted,
    differingCopies,
    adding,
    onKeep: (entry) =>
      void run(entry.path, async () => {
        const kept = await keepFile(chatStore, entry);
        return "error" in kept ? kept.error : notify("library.toast.kept");
      }),
    onKeepAndContext: (entry) =>
      void run(entry.path, async () => {
        const kept = await keepFile(chatStore, entry);
        if ("error" in kept) return kept.error;
        // The file stays kept when the second step is refused; the runtime's reason is shown.
        const failure = await setFileContext(chatStore, entry, kept.path, true);
        return failure ?? notify("library.toast.keptAndContext");
      }),
    onSetInContext: (entry, inContext) =>
      void run(entry.path, async () => {
        const failure = await setFileContext(chatStore, entry, entry.path, inContext);
        return (
          failure ??
          notify(inContext ? "library.toast.addedContext" : "library.toast.removedContext")
        );
      }),
    onDelete: async (entry, sessionId) => {
      const top = entry.path.split("/").slice(0, 2).join("/");
      await run(top, async () => {
        const outcome = await chatStore.executeRaw("removeChatLibraryEntry", {
          sessionId,
          path: top
        });
        const failure = refusal(outcome, uiText("library.deleteFailed"));
        if (failure) return failure;
        const deletedId = resultOf(outcome)?.deletedId;
        const undo =
          typeof deletedId === "string"
            ? {
                action: {
                  title: uiText("library.toast.undo"),
                  run: () => void restore(deletedId, entry.projectId)
                }
              }
            : {};
        showToast(uiText("library.toast.deleted", { name: libraryFileName(entry) }), {
          isError: false,
          ...undo
        });
        return null;
      });
    },
    onRestore: (file) => {
      if (projectId) void restore(file.id, projectId);
    },
    onPurge: async (file) => {
      if (!projectId) return;
      await run(file.id, async () =>
        refusal(
          await chatStore.executeRaw("purgeDeletedProjectFile", { projectId, id: file.id }),
          uiText("library.purgeFailed")
        )
      );
    },
    onAddFiles: grants && projectId ? () => void add(grants.addLibraryFiles) : undefined,
    onDropGrants:
      grants && projectId
        ? (dropped) => void add((id) => grants.addDroppedLibraryFiles(id, dropped))
        : undefined
  };
}
