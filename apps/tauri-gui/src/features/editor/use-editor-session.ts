/**
 * Editor session owner: open tabs over the engine's per-file documents.
 * Loads text / image previews through the file IO port, saves through
 * `writeWorkspaceFile` checkpoint + conflict semantics (never a silent
 * overwrite), re-reads open files when the runtime's `workspaceFilesRevision`
 * moves (clean tabs reload in place, dirty tabs get a "Changed on disk"
 * decision, vanished files keep their buffer as "Deleted from disk"), and
 * follows explorer renames / deletions. Layout lives in `WorkspaceEditor.tsx`.
 */

import { MAX_READ_MAX_BYTES } from "@mokun/runtime/ipc/browser";
import { useCallback, useEffect, useRef, useState, type MutableRefObject } from "react";
import type { WorkspaceFileEvents } from "../../domain/workspace-file-events.js";
import { basename } from "../../domain/workspace-path.js";
import { uiText } from "../../i18n/ui-text.js";
import type { EditorDocumentInit, EditorHandle } from "./editor-adapter.js";
import type { EditorFileIO, EditorLineReveal, EditorOpenRequest } from "./editor-file-io.js";
import {
  classifyReadFailure,
  defaultViewMode,
  filePresentation,
  imageDataUrl
} from "./editor-file-kind.js";
import { useRevisionRefresh } from "./use-revision-refresh.js";
import { detectEol, detectIndentation } from "./editor-status.js";
import {
  EMPTY_TABS,
  activateTab,
  closeTabs,
  findTab,
  markDeleted,
  openTab,
  pinTab,
  renameTabs,
  updateTab,
  type EditorTab,
  type EditorViewMode,
  type TabsState
} from "./editor-tabs.js";

export interface PendingClose {
  paths: string[];
  dirty: string[];
}

interface SessionInput {
  fileIO: EditorFileIO;
  handleRef: MutableRefObject<EditorHandle | null>;
  openRequest: EditorOpenRequest | null | undefined;
  filesRevision: number;
  fileEvents: WorkspaceFileEvents | undefined;
  /** Parked behind another project: no disk re-reads until shown again (they run then, once). */
  suspended: boolean;
}

function textInit(path: string, text: string): EditorDocumentInit {
  return { text, fileName: basename(path), eol: detectEol(text), indent: detectIndentation(text) };
}

export function useEditorSession({
  fileIO,
  handleRef,
  openRequest,
  filesRevision,
  fileEvents,
  suspended
}: SessionInput) {
  const [tabs, setTabsState] = useState<TabsState>(EMPTY_TABS);
  const tabsRef = useRef(tabs);
  const setTabs = useCallback((update: (prev: TabsState) => TabsState) => {
    tabsRef.current = update(tabsRef.current);
    setTabsState(tabsRef.current);
  }, []);
  const [savingPath, setSavingPath] = useState<string | null>(null);
  const [savedPath, setSavedPath] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<{ path: string; message: string } | null>(null);
  const [pendingClose, setPendingClose] = useState<PendingClose | null>(null);
  /** Loaded text for documents the engine has not shown yet. */
  const inits = useRef(new Map<string, EditorDocumentInit>());
  /** Last text known to be on disk (load / save / reload). */
  const diskText = useRef(new Map<string, string>());
  /** Disk mtime observed for a dirty tab whose file changed underneath it. */
  const diskMtime = useRef(new Map<string, number>());

  const patch = useCallback(
    (path: string, change: Partial<EditorTab>) => setTabs((prev) => updateTab(prev, path, change)),
    [setTabs]
  );

  const forget = useCallback(
    (path: string) => {
      inits.current.delete(path);
      diskText.current.delete(path);
      diskMtime.current.delete(path);
      handleRef.current?.closeDocument(path);
    },
    [handleRef]
  );

  const load = useCallback(
    async (path: string): Promise<void> => {
      const alive = (): boolean => findTab(tabsRef.current, path) !== undefined;
      if (filePresentation(path) === "image" && fileIO.readFileBase64) {
        const result = await fileIO.readFileBase64(path, { maxBytes: MAX_READ_MAX_BYTES });
        if (!alive()) return;
        if (result.ok) {
          patch(path, {
            content: {
              kind: "image",
              dataUrl: imageDataUrl(result.contentBase64, result.mimeType),
              mimeType: result.mimeType,
              sizeBytes: result.sizeBytes
            },
            modifiedAtMs: result.modifiedAtMs
          });
          return;
        }
        const kind = classifyReadFailure(result.error, result.sizeBytes);
        patch(path, {
          content:
            kind === "too-large"
              ? { kind: "too-large", sizeBytes: result.sizeBytes ?? null }
              : { kind: "error", message: result.error }
        });
        return;
      }
      const result = await fileIO.readFile(path, { maxBytes: MAX_READ_MAX_BYTES });
      if (!alive()) return;
      if (!result.ok) {
        const kind = classifyReadFailure(result.error, result.sizeBytes);
        patch(path, {
          content:
            kind === "too-large" || kind === "binary"
              ? { kind, sizeBytes: result.sizeBytes ?? null }
              : { kind: "error", message: result.error }
        });
        return;
      }
      const init = textInit(path, result.content);
      inits.current.set(path, init);
      diskText.current.set(path, result.content);
      patch(path, {
        content: { kind: "text", eol: init.eol, indent: init.indent },
        modifiedAtMs: result.modifiedAtMs,
        disk: "synced"
      });
    },
    [fileIO, patch]
  );

  const open = useCallback(
    (path: string, pinned: boolean): void => {
      const result = openTab(tabsRef.current, path, {
        pinned,
        view: defaultViewMode(filePresentation(path))
      });
      setTabs(() => result.state);
      if (result.replaced) forget(result.replaced);
      if (result.created) void load(path);
    },
    [setTabs, forget, load]
  );

  const lastNonce = useRef<number | null>(null);
  const focusPath = useRef<string | null>(null);
  const pendingReveal = useRef<{ path: string; reveal: EditorLineReveal } | null>(null);
  useEffect(() => {
    if (!openRequest || openRequest.nonce === lastNonce.current) return;
    lastNonce.current = openRequest.nonce;
    focusPath.current = openRequest.focus === true ? openRequest.path : null;
    pendingReveal.current = openRequest.reveal
      ? { path: openRequest.path, reveal: openRequest.reveal }
      : null;
    open(openRequest.path, openRequest.pinned);
  }, [openRequest, open]);

  // Show the active text document in the engine (created from its load).
  const active = findTab(tabs, tabs.activePath);
  const activeTextReady = active?.content.kind === "text";
  const activePath = active?.path ?? null;
  useEffect(() => {
    const handle = handleRef.current;
    if (!handle || activePath === null || !activeTextReady) return;
    handle.showDocument(activePath, () => {
      const init = inits.current.get(activePath) ?? textInit(activePath, "");
      inits.current.delete(activePath);
      return init;
    });
  }, [handleRef, activePath, activeTextReady]);

  const openNonce = openRequest?.nonce;
  useEffect(() => {
    const handle = handleRef.current;
    if (!handle || !activeTextReady || activePath === null) return;
    if (focusPath.current !== activePath) return;
    focusPath.current = null;
    handle.focus();
  }, [handleRef, activePath, activeTextReady, openNonce]);

  // Reveal the requested lines once that file's text is the shown document.
  useEffect(() => {
    const handle = handleRef.current;
    const pending = pendingReveal.current;
    if (!handle || !activeTextReady || pending === null || pending.path !== activePath) return;
    pendingReveal.current = null;
    handle.revealLines(pending.reveal.line, pending.reveal.endLine);
  }, [handleRef, activePath, activeTextReady, openNonce]);

  const onDocChange = useCallback(
    (path: string, dirty: boolean): void => {
      setTabs((prev) => {
        const tab = findTab(prev, path);
        if (!tab || (tab.dirty === dirty && (!dirty || !tab.preview))) return prev;
        // Editing pins a preview tab (VS Code).
        return updateTab(prev, path, { dirty, ...(dirty ? { preview: false } : {}) });
      });
    },
    [setTabs]
  );

  const save = useCallback(
    async (path: string, force = false): Promise<boolean> => {
      const tab = findTab(tabsRef.current, path);
      const handle = handleRef.current;
      if (!tab || tab.content.kind !== "text" || !handle?.hasDocument(path)) return false;
      const content = handle.getContent(path);
      setSavingPath(path);
      setSaveError(null);
      try {
        const result = await fileIO.writeFile(path, content, tab.modifiedAtMs, force || undefined);
        if (result.ok) {
          handle.markClean(path, content);
          diskText.current.set(path, content);
          diskMtime.current.delete(path);
          patch(path, {
            modifiedAtMs: result.modifiedAtMs ?? tab.modifiedAtMs,
            conflict: false,
            disk: "synced"
          });
          setSavedPath(path);
          return true;
        }
        if (result.conflict === true) patch(path, { conflict: true });
        else setSaveError({ path, message: result.error ?? uiText("editor.status.saveFailed") });
        return false;
      } catch {
        setSaveError({ path, message: uiText("editor.status.saveFailed") });
        return false;
      } finally {
        setSavingPath(null);
      }
    },
    [fileIO, handleRef, patch]
  );

  useEffect(() => {
    if (savedPath === null) return;
    const timer = window.setTimeout(() => setSavedPath(null), 1600);
    return () => window.clearTimeout(timer);
  }, [savedPath]);

  /** Replace the buffer with the disk version (Reload on a conflict / change banner). */
  const reloadFromDisk = useCallback(
    async (path: string): Promise<void> => {
      const result = await fileIO.readFile(path, { maxBytes: MAX_READ_MAX_BYTES });
      if (!result.ok) {
        setSaveError({ path, message: result.error });
        return;
      }
      handleRef.current?.replaceContent(path, result.content, { markClean: true });
      diskText.current.set(path, result.content);
      diskMtime.current.delete(path);
      patch(path, { modifiedAtMs: result.modifiedAtMs, conflict: false, disk: "synced" });
    },
    [fileIO, handleRef, patch]
  );

  /** Keep the buffer: the observed disk version becomes the save baseline (explicit choice). */
  const keepMine = useCallback(
    (path: string): void => {
      const mtime = diskMtime.current.get(path);
      diskMtime.current.delete(path);
      patch(path, { disk: "synced", ...(mtime !== undefined ? { modifiedAtMs: mtime } : {}) });
    },
    [patch]
  );

  const refresh = useCallback(async (): Promise<void> => {
    for (const tab of tabsRef.current.tabs) {
      if (tab.content.kind !== "text") continue;
      const path = tab.path;
      const result = await fileIO.readFile(path, { maxBytes: MAX_READ_MAX_BYTES });
      const current = findTab(tabsRef.current, path);
      if (!current || current.content.kind !== "text") continue;
      if (!result.ok) {
        if (classifyReadFailure(result.error) === "missing") {
          setTabs((prev) => markDeleted(prev, path));
        }
        continue;
      }
      if (current.disk !== "deleted" && result.modifiedAtMs === current.modifiedAtMs) continue;
      const handle = handleRef.current;
      const shown = handle?.hasDocument(path) === true;
      if (!shown) {
        inits.current.set(path, textInit(path, result.content));
      } else if (handle && !handle.isDirty(path)) {
        handle.replaceContent(path, result.content, { markClean: true });
      } else if (diskText.current.get(path) !== result.content) {
        diskMtime.current.set(path, result.modifiedAtMs);
        patch(path, { disk: "changed" });
        continue;
      }
      diskText.current.set(path, result.content);
      patch(path, { modifiedAtMs: result.modifiedAtMs, disk: "synced" });
    }
  }, [fileIO, handleRef, patch, setTabs]);

  useRevisionRefresh(filesRevision, suspended, refresh);

  useEffect(() => {
    if (!fileEvents) return;
    return fileEvents.subscribe((event) => {
      if (event.kind === "renamed") {
        const renamed = renameTabs(tabsRef.current, event.from, event.to);
        for (const [from, to] of renamed.moves) {
          handleRef.current?.renameDocument(from, to, basename(to));
          for (const map of [inits.current, diskText.current, diskMtime.current] as Array<
            Map<string, unknown>
          >) {
            if (!map.has(from)) continue;
            map.set(to, map.get(from));
            map.delete(from);
          }
        }
        setTabs(() => renamed.state);
      } else if (event.kind === "deleted") {
        setTabs((prev) => markDeleted(prev, event.path));
      }
    });
  }, [fileEvents, handleRef, setTabs]);

  const closeNow = useCallback(
    (paths: readonly string[]): void => {
      setTabs((prev) => closeTabs(prev, paths));
      for (const path of paths) forget(path);
    },
    [setTabs, forget]
  );

  const requestClose = useCallback(
    (paths: readonly string[]): void => {
      const dirty = paths.filter((path) => findTab(tabsRef.current, path)?.dirty === true);
      if (dirty.length === 0) closeNow(paths);
      else setPendingClose({ paths: [...paths], dirty });
    },
    [closeNow]
  );

  const resolvePendingClose = useCallback(
    async (choice: "save" | "discard" | "cancel"): Promise<void> => {
      const pending = pendingClose;
      setPendingClose(null);
      if (!pending || choice === "cancel") return;
      if (choice === "save") {
        for (const path of pending.dirty) {
          if (!(await save(path))) return;
        }
      }
      closeNow(pending.paths);
    },
    [pendingClose, save, closeNow]
  );

  return {
    tabs,
    active,
    savingPath,
    savedPath,
    saveError,
    pendingClose,
    activate: (path: string) => setTabs((prev) => activateTab(prev, path)),
    pin: (path: string) => setTabs((prev) => pinTab(prev, path)),
    setView: (path: string, view: EditorViewMode) => patch(path, { view }),
    dismissSaveError: () => setSaveError(null),
    open,
    save,
    reloadFromDisk,
    keepMine,
    onDocChange,
    requestClose,
    resolvePendingClose
  };
}

export type EditorSession = ReturnType<typeof useEditorSession>;
