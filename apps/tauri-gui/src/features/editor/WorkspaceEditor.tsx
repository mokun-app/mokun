/**
 * Workspace editor surface — the code-surface companion beside the chat
 * (sized by the shell resolver): a Canvas-height header (tab pills, view
 * switch, Hide) + breadcrumb + engine / preview + status bar
 * (Swift `WorkspaceEditorPanel.topBar`). The explorer (inspector Files tab) is the single file tree; this view
 * opens what it is asked to open (`openRequest`) and reports the active path
 * back so the explorer can highlight it. Session state (tabs, loads, saves,
 * disk refresh, rename/delete following) lives in `use-editor-session.ts`;
 * the engine stays behind `editor-adapter.ts`.
 *
 * Saves go through `writeWorkspaceFile` checkpoint/conflict semantics — never
 * straight to disk — so manual edits stay undoable via rewind, and a conflict
 * offers reload vs. overwrite, never a silent one.
 */

import { Divider } from "../../ui/primitives/Divider.js";
import type { JSX, KeyboardEvent as ReactKeyboardEvent, MutableRefObject } from "react";
import { useEffect, useRef, useState } from "react";
import { APP_SHORTCUTS, shortcutLabel } from "../../application/app-menu-model.js";
import { defaultStorage, readJson, writeJson } from "../../application/storage.js";
import type { DesktopPlatform } from "../../domain/capabilities.js";
import type { WorkspaceFileEvents } from "../../domain/workspace-file-events.js";
import { basename } from "../../domain/workspace-path.js";
import { uiText } from "../../i18n/ui-text.js";
import { uiAction } from "../../ui/actions/ui-actions.js";
import { AlertDialog, destructiveAction } from "../../ui/primitives/AlertDialog.js";
import { paletteFor, type ThemeMode } from "../../ui/theme/tokens.js";
import { explorerAbsolutePath } from "../inspector/explorer-context-menu.js";
import {
  codeMirrorEngine,
  type EditorCursorInfo,
  type EditorEngine,
  type EditorHandle
} from "./editor-adapter.js";
import { EditorBanner, EditorBreadcrumb, EditorStatusBar } from "./EditorChrome.js";
import { filePresentation, supportsPreview, svgDataUrl } from "./editor-file-kind.js";
import { EditorBody } from "./EditorBody.js";
import { EditorHeader } from "./EditorHeader.js";
import { useEditorActions } from "./use-editor-actions.js";
import { closeTargets, cycleTab } from "./editor-tabs.js";
import type { EditorFileIO, EditorOpenRequest } from "./editor-file-io.js";
import { useHideOnLastTabClosed, useUnsavedReport } from "./use-editor-reports.js";
import { useEditorSession, type EditorSession } from "./use-editor-session.js";

export type {
  EditorFileIO,
  EditorOpenRequest,
  ReadFileOutcome,
  WriteFileOutcome
} from "./editor-file-io.js";

export interface WorkspaceEditorProps {
  mode: ThemeMode;
  engine?: EditorEngine;
  fileIO: EditorFileIO;
  workspaceRoot?: string | null;
  /** Latest open request from the explorer / Quick Open / chat links. */
  openRequest?: EditorOpenRequest | null;
  /** Runtime `workspaceFilesRevision` — open files re-read when it moves. */
  filesRevision?: number;
  /** Explorer rename/delete announcements (tabs follow the file). */
  fileEvents?: WorkspaceFileEvents;
  platform?: DesktopPlatform;
  onActivePathChange?: (path: string | null) => void;
  /** Reveals a workspace-relative path in the explorer. */
  onRevealInExplorer?: (path: string) => void;
  /** Opens an absolute path with the OS default app. */
  onOpenExternal?: (absolutePath: string) => void;
  /** Shows an absolute path in the OS file manager. */
  onRevealInOs?: (absolutePath: string) => void;
  onQuickOpen?: () => void;
  /** Optional owner handle (focus, programmatic edits); mirrored internally. */
  handleRef?: MutableRefObject<EditorHandle | null>;
  /**
   * Hides the editor companion (Swift `isPanelVisible = false`): the header
   * close button, and closing the last tab. Buffers stay in the session.
   */
  onClose?: (() => void) | undefined;
  /** Another project's editor kept for its unsaved edits: it never touches disk until shown again. */
  parked?: boolean;
  /** The paths of tabs with unsaved edits, whenever they change (the shell's quit question lists them). */
  onUnsavedChange?: ((paths: readonly string[]) => void) | undefined;
}

const WRAP_KEY = "mokun.editor.wordWrap";

function loadWordWrap(): boolean {
  try {
    return readJson<boolean>(defaultStorage(), WRAP_KEY) === true;
  } catch {
    return false;
  }
}

function saveWordWrap(value: boolean): void {
  try {
    writeJson(defaultStorage(), WRAP_KEY, value);
  } catch {
    // Per-viewer convenience only.
    return;
  }
}

function copyText(text: string): void {
  void navigator.clipboard?.writeText(text).catch(() => undefined);
}

export function WorkspaceEditor({
  mode,
  engine = codeMirrorEngine,
  fileIO,
  workspaceRoot = null,
  openRequest = null,
  filesRevision = 0,
  fileEvents,
  platform = "linux",
  onActivePathChange,
  onRevealInExplorer,
  onOpenExternal,
  onRevealInOs,
  onQuickOpen,
  handleRef,
  onClose,
  parked = false,
  onUnsavedChange
}: WorkspaceEditorProps): JSX.Element {
  const palette = paletteFor(mode);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const innerHandle = useRef<EditorHandle | null>(null);
  const sessionRef = useRef<EditorSession | null>(null);
  const [cursor, setCursor] = useState<EditorCursorInfo | null>(null);
  const [wordWrap, setWordWrap] = useState(loadWordWrap);
  const [docVersion, setDocVersion] = useState(0);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const handle = engine.create(container, {
      mode,
      readOnly: false,
      wordWrap,
      onDocChange: (docId, dirty) => {
        sessionRef.current?.onDocChange(docId, dirty);
        setDocVersion((value) => value + 1);
      },
      onCursorChange: setCursor,
      onSave: () => {
        const session = sessionRef.current;
        const path = session?.tabs.activePath;
        if (session && path) void session.save(path);
      }
    });
    innerHandle.current = handle;
    if (handleRef) handleRef.current = handle;
    return () => {
      innerHandle.current = null;
      if (handleRef) handleRef.current = null;
      handle.destroy();
    };
    // The engine mounts once per engine; preferences are pushed below.
  }, [engine]);

  const session = useEditorSession({
    fileIO,
    handleRef: innerHandle,
    openRequest,
    filesRevision,
    fileEvents,
    suspended: parked
  });
  sessionRef.current = session;
  const { tabs, active } = session;
  useUnsavedReport(tabs, onUnsavedChange);
  const activePath = active?.path ?? null;

  useEffect(() => innerHandle.current?.setMode(mode), [mode]);
  useEffect(() => {
    innerHandle.current?.setWordWrap(wordWrap);
    saveWordWrap(wordWrap);
  }, [wordWrap]);
  useEffect(() => onActivePathChange?.(activePath), [activePath, onActivePathChange]);
  useHideOnLastTabClosed(tabs.tabs.length, onClose);

  const presentation = activePath ? filePresentation(activePath) : "text";
  const previewable = supportsPreview(presentation) && active?.content.kind === "text";
  const view = previewable ? (active?.view ?? "code") : "code";
  const [previewText, setPreviewText] = useState("");
  useEffect(() => {
    if (!previewable || view === "code" || !activePath) return;
    const timer = window.setTimeout(
      () => setPreviewText(innerHandle.current?.getContent(activePath) ?? ""),
      120
    );
    return () => window.clearTimeout(timer);
  }, [previewable, view, activePath, docVersion, active?.content.kind]);

  const closeShortcut = shortcutLabel({ key: "W", mods: ["mod"] }, platform);
  const absolute = (path: string): string | null =>
    workspaceRoot ? explorerAbsolutePath(workspaceRoot, path) : null;
  const openExternal =
    onOpenExternal && activePath && workspaceRoot
      ? () => onOpenExternal(explorerAbsolutePath(workspaceRoot, activePath))
      : undefined;

  const actions = useEditorActions({
    mode,
    platform,
    session,
    handle: innerHandle,
    workspaceRoot,
    wordWrap,
    toggleWordWrap: () => setWordWrap((value) => !value),
    onOpenExternal,
    onRevealInOs,
    onRevealInExplorer
  });

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    const mod = event.metaKey || event.ctrlKey;
    const key = event.key.toLowerCase();
    if (mod && !event.shiftKey && !event.altKey && key === "w") {
      event.preventDefault();
      event.stopPropagation();
      if (activePath) session.requestClose([activePath]);
    } else if (event.ctrlKey && event.key === "Tab") {
      event.preventDefault();
      event.stopPropagation();
      const next = cycleTab(tabs, event.shiftKey ? -1 : 1);
      if (next) session.activate(next);
    } else if (mod && !event.altKey && key === "s") {
      event.preventDefault();
      event.stopPropagation();
      if (activePath && !event.defaultPrevented) void session.save(activePath);
    } else if (event.defaultPrevented) {
      // The engine consumed the key (e.g. Mod+L select line): global chrome
      // hotkeys must not fire on top of it.
      event.stopPropagation();
    }
  };

  const saveState =
    session.savingPath === activePath && activePath
      ? "saving"
      : session.savedPath === activePath && activePath
        ? "saved"
        : active?.dirty
          ? "dirty"
          : "idle";
  const pending = session.pendingClose;

  return (
    <div
      onKeyDown={onKeyDown}
      style={{
        display: "flex",
        flexDirection: "column",
        height: "100%",
        minHeight: 0,
        background: palette.panelBackground
      }}
    >
      {tabs.tabs.length > 0 || onClose ? (
        <EditorHeader
          mode={mode}
          tabs={tabs}
          closeShortcut={closeShortcut}
          onActivate={session.activate}
          onPin={session.pin}
          menuActions={{
            close: (scope, path) => session.requestClose(closeTargets(tabs, path, scope)),
            copy: copyText,
            absolutePath: absolute,
            revealInExplorer: onRevealInExplorer,
            pin: session.pin,
            revealInOs: actions.revealPathInOs,
            revealInOsLabel: actions.revealInOsLabel
          }}
          actions={actions.input}
          view={
            active && previewable
              ? { mode: view, onSelect: (next) => session.setView(active.path, next) }
              : null
          }
          onClose={onClose}
        />
      ) : null}
      {active ? (
        <EditorBreadcrumb
          mode={mode}
          path={active.path}
          dirty={active.dirty}
          onRevealFolder={onRevealInExplorer}
        />
      ) : null}
      {active?.conflict ? (
        <EditorBanner
          mode={mode}
          tone="danger"
          actions={[
            {
              label: uiAction("page.reload").label,
              onSelect: () => void session.reloadFromDisk(active.path)
            },
            {
              label: uiText("editor.banner.overwrite"),
              tone: "danger",
              onSelect: () => void session.save(active.path, true)
            }
          ]}
        >
          {uiText("editor.banner.conflict")}
        </EditorBanner>
      ) : active?.disk === "changed" ? (
        <EditorBanner
          mode={mode}
          tone="warning"
          actions={[
            {
              label: uiAction("page.reload").label,
              onSelect: () => void session.reloadFromDisk(active.path)
            },
            {
              label: uiText("editor.banner.keepMine"),
              onSelect: () => session.keepMine(active.path)
            }
          ]}
        >
          {uiText("editor.banner.changed")}
        </EditorBanner>
      ) : active?.disk === "deleted" ? (
        <EditorBanner mode={mode} tone="warning">
          {uiText("editor.banner.deleted")}
        </EditorBanner>
      ) : null}
      {session.saveError && session.saveError.path === activePath ? (
        <EditorBanner
          mode={mode}
          tone="danger"
          actions={[{ label: uiText("editor.banner.dismiss"), onSelect: session.dismissSaveError }]}
        >
          {session.saveError.message}
        </EditorBanner>
      ) : null}
      {active ? <Divider mode={mode} strength="section" /> : null}
      <EditorBody
        mode={mode}
        containerRef={containerRef}
        active={active ?? null}
        view={view}
        presentation={presentation}
        previewText={previewText}
        previewSrc={presentation === "svg" ? svgDataUrl(previewText) : null}
        onOpenExternal={openExternal}
        emptyHint={uiText("editor.emptyHint", {
          shortcut: shortcutLabel(APP_SHORTCUTS.quickOpen, platform)
        })}
        onQuickOpen={onQuickOpen}
      />
      {active ? (
        <EditorStatusBar
          mode={mode}
          info={{
            cursor: active.content.kind === "text" && view !== "preview" ? cursor : null,
            language:
              active.content.kind === "image"
                ? uiText("editor.image")
                : engine.describeLanguage(active.path),
            indent: active.content.kind === "text" ? active.content.indent : null,
            eol: active.content.kind === "text" ? active.content.eol : null,
            save: saveState,
            wordWrap
          }}
          onToggleWordWrap={() => setWordWrap((value) => !value)}
          onGoToLine={() => innerHandle.current?.runCommand("gotoLine")}
          goToLineShortcut={actions.input.shortcuts.gotoLine}
          onSave={active.dirty ? () => void session.save(active.path) : undefined}
        />
      ) : null}
      {actions.reloadDialog}
      {pending ? (
        <AlertDialog
          mode={mode}
          title={
            pending.dirty.length === 1
              ? uiText("editor.closeDialog.titleOne", { name: basename(pending.dirty[0] ?? "") })
              : uiText("editor.closeDialog.titleMany", { count: pending.dirty.length })
          }
          message={uiText("editor.closeDialog.message")}
          actions={[
            {
              label: uiText("editor.closeDialog.cancel"),
              role: "cancel",
              onSelect: () => void session.resolvePendingClose("cancel")
            },
            destructiveAction(
              "editor.discard",
              uiText("editor.closeDialog.dontSave"),
              () => void session.resolvePendingClose("discard")
            ),
            {
              label: uiText("editor.closeDialog.save"),
              role: "default",
              onSelect: () => void session.resolvePendingClose("save")
            }
          ]}
          onDismiss={() => void session.resolvePendingClose("cancel")}
        />
      ) : null}
    </div>
  );
}
