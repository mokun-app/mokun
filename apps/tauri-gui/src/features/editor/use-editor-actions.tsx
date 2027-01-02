/**
 * What the editor header's "Editor actions" menu and the tab context menu's file-manager entries
 * need from the editor: the menu input, the OS reveal for a tab, and the confirmation that stands
 * before a reload would replace unsaved edits.
 */

import { useState, type JSX, type MutableRefObject } from "react";
import { shortcutLabel } from "../../application/app-menu-model.js";
import { platformCopy, type DesktopPlatform } from "../../domain/capabilities.js";
import { basename } from "../../domain/workspace-path.js";
import { uiText } from "../../i18n/ui-text.js";
import { AlertDialog, destructiveAction } from "../../ui/primitives/AlertDialog.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { mentionInComposer } from "../inspector/composer-mention.js";
import { explorerAbsolutePath } from "../inspector/explorer-context-menu.js";
import { focusComposer } from "../shell/document-commands.js";
import type { EditorCursorInfo, EditorHandle } from "./editor-adapter.js";
import type { EditorActionsInput } from "./editor-actions-menu.js";
import { closeTargets } from "./editor-tabs.js";
import type { EditorSession } from "./use-editor-session.js";

export interface EditorActionsParams {
  mode: ThemeMode;
  platform: DesktopPlatform;
  session: EditorSession;
  handle: MutableRefObject<EditorHandle | null>;
  workspaceRoot: string | null;
  cursor: EditorCursorInfo | null;
  wordWrap: boolean;
  toggleWordWrap: () => void;
  onOpenExternal: ((absolutePath: string) => void) | undefined;
  onRevealInOs: ((absolutePath: string) => void) | undefined;
  onRevealInExplorer: ((path: string) => void) | undefined;
}

export interface EditorActions {
  input: EditorActionsInput;
  /** Shows a workspace-relative path in the OS file manager; absent without a root. */
  revealPathInOs: ((relativePath: string) => void) | undefined;
  revealInOsLabel: string;
  reloadDialog: JSX.Element | null;
}

/** Names `lines` of a file in the message: `@path:12-18`. */
const mentionLines =
  (path: string, { first, last }: { first: number; last: number }) =>
  (): void =>
    void mentionInComposer(`${path}:${first === last ? first : `${first}-${last}`}`);

/** The editor's Mod+L: names the selected lines in the message, or only goes there. */
export function editorToChat(
  path: string | null | undefined,
  lines: { first: number; last: number } | null
): void {
  if (path && lines) mentionLines(path, lines)();
  else focusComposer();
}

export function useEditorActions(params: EditorActionsParams): EditorActions {
  const { mode, platform, session, workspaceRoot, onOpenExternal, onRevealInOs } = params;
  const [reloadAsk, setReloadAsk] = useState<string | null>(null);
  const { tabs, active } = session;
  const activePath = active?.path ?? null;
  const absolute = (path: string): string | null =>
    workspaceRoot ? explorerAbsolutePath(workspaceRoot, path) : null;
  const ofActive = (
    open: ((absolutePath: string) => void) | undefined
  ): (() => void) | undefined => {
    const target = activePath ? absolute(activePath) : null;
    return open && target !== null ? () => open(target) : undefined;
  };
  const revealInOsLabel = platformCopy(platform).revealInFileManager;
  const input: EditorActionsInput = {
    active: active
      ? { dirty: active.dirty, isText: active.content.kind === "text", loading: false }
      : null,
    wordWrap: params.wordWrap,
    shortcuts: {
      save: shortcutLabel({ key: "S", mods: ["mod"] }, platform),
      find: shortcutLabel({ key: "F", mods: ["mod"] }, platform),
      gotoLine: shortcutLabel({ key: "G", mods: ["ctrl"] }, platform),
      toggleComment: shortcutLabel({ key: "/", mods: ["mod"] }, platform),
      addToChat: shortcutLabel({ key: "L", mods: ["mod"] }, platform)
    },
    revealInOsLabel,
    save: () => activePath && void session.save(activePath),
    reload: () => {
      if (!active) return;
      if (active.dirty) setReloadAsk(active.path);
      else void session.reloadFromDisk(active.path);
    },
    command: (command) => params.handle.current?.runCommand(command),
    toggleWordWrap: params.toggleWordWrap,
    addToChat:
      activePath && params.cursor?.selectedLines
        ? mentionLines(activePath, params.cursor.selectedLines)
        : undefined,
    revealInExplorer:
      params.onRevealInExplorer && activePath
        ? () => params.onRevealInExplorer?.(activePath)
        : undefined,
    revealInOs: ofActive(onRevealInOs),
    openExternal: ofActive(onOpenExternal),
    closeAll: () => session.requestClose(closeTargets(tabs, activePath ?? "", "all"))
  };
  return {
    input,
    revealPathInOs: onRevealInOs
      ? (path) => {
          const target = absolute(path);
          if (target !== null) onRevealInOs(target);
        }
      : undefined,
    revealInOsLabel,
    reloadDialog: reloadAsk ? (
      <AlertDialog
        mode={mode}
        title={uiText("editor.actions.reloadTitle")}
        message={uiText("editor.actions.reloadMessage", { name: basename(reloadAsk) })}
        actions={[
          {
            label: uiText("editor.closeDialog.cancel"),
            role: "cancel",
            onSelect: () => setReloadAsk(null)
          },
          destructiveAction("editor.discard", uiText("editor.actions.reload"), () => {
            void session.reloadFromDisk(reloadAsk);
            setReloadAsk(null);
          })
        ]}
        onDismiss={() => setReloadAsk(null)}
      />
    ) : null
  };
}
