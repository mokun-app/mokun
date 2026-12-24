/**
 * "Quit with unsaved changes?": the question the shell puts before a quit or window close while
 * editor buffers hold edits (`tray_set_unsaved`, `tray-unsaved-quit-request`). It names the
 * files, like the Mac's quit alert, and answers the shell with `tray_quit` or `tray_quit_cancel`.
 */

import type { JSX } from "react";
import { useEffect, useState } from "react";
import { createUnsavedBridge, trayBridgeAvailable } from "../infrastructure/tauri/tray-bridge.js";
import type { UnsavedAsk, UnsavedBridge } from "../infrastructure/tauri/tray-bridge.js";
import { uiText } from "../i18n/ui-text.js";
import { currentUiPlatform } from "../ui/ui-platform.js";
import { AlertDialog } from "../ui/primitives/AlertDialog.js";
import type { ThemeMode } from "../ui/theme/tokens.js";
import type { GuardedShell } from "./use-guarded-shell.js";

/** Names shown before "+N more" (Swift `WorkspaceEditorStore.namedFilesLimit`). @provenance contract */
const NAMED_FILES_LIMIT = 5;

/** Windows says "Exit", the other desktops "Quit". */
function quitWord(): "" | "Windows" {
  return currentUiPlatform() === "windows" ? "Windows" : "";
}

function namedFiles(names: readonly string[]): string {
  const shown = names.slice(0, NAMED_FILES_LIMIT).join(", ");
  const more = names.length > NAMED_FILES_LIMIT ? ` +${names.length - NAMED_FILES_LIMIT}` : "";
  return `${shown}${more}`;
}

export function unsavedQuitMessage(
  names: readonly string[],
  agentsStop = false,
  restart = false
): string {
  // A restart reads the same on every desktop; only quitting has a Windows word.
  const word = quitWord();
  const named = { names: namedFiles(names) };
  let message: string;
  if (names.length === 0) {
    message = restart
      ? uiText("editor.quitDialog.restartMessageNoNames")
      : uiText(`editor.quitDialog.messageNoNames${word}`);
  } else {
    message = restart
      ? uiText("editor.quitDialog.restartMessage", named)
      : uiText(`editor.quitDialog.message${word}`, named);
  }
  // Quitting ends scheduled agents too: the one dialog carries both warnings.
  return agentsStop ? `${message}\n\n${uiText("tray.quitTitle")}` : message;
}

type Asked = UnsavedAsk & { names: string[] };

/**
 * The shell asks to quit: pending design drafts are written first. What is left decides: nothing
 * (no buffers, no agents to stop) quits at once, otherwise the dialog asks as before.
 */
async function settleQuit(
  bridge: UnsavedBridge,
  unsaved: GuardedShell["unsaved"],
  request: UnsavedAsk,
  ask: (asked: Asked) => void
): Promise<void> {
  await unsaved.flush();
  const names = unsaved.names();
  if (names.length === 0 && !request.agentsStop && !unsaved.flushable()) {
    await bridge.quit().catch(() => undefined);
    return;
  }
  ask({ ...request, names });
}

export function UnsavedQuitDialog({
  mode,
  unsaved,
  bridge = trayBridgeAvailable() ? createUnsavedBridge() : null
}: {
  mode: ThemeMode;
  unsaved: GuardedShell["unsaved"];
  bridge?: UnsavedBridge | null;
}): JSX.Element | null {
  const [asked, setAsked] = useState<Asked | null>(null);
  useEffect(() => {
    if (!bridge) return undefined;
    const sync = (): void =>
      void bridge
        .setUnsaved(unsaved.names().length > 0 || unsaved.flushable())
        .catch(() => undefined);
    sync();
    return unsaved.subscribe(sync);
  }, [bridge, unsaved]);
  useEffect(() => {
    if (!bridge) return undefined;
    let stop: (() => void) | null = null;
    let disposed = false;
    void bridge
      .onQuitRequest((request) => void settleQuit(bridge, unsaved, request, setAsked))
      .then((unlisten) => {
        if (disposed) unlisten();
        else stop = unlisten;
      })
      .catch(() => undefined);
    return () => {
      disposed = true;
      stop?.();
    };
  }, [bridge, unsaved]);
  if (!bridge || asked === null) return null;
  const answer = (quit: boolean): void => {
    setAsked(null);
    void (quit ? bridge.quit() : bridge.cancelQuit()).catch(() => undefined);
  };
  return (
    <AlertDialog
      mode={mode}
      title={
        asked.restart
          ? uiText("editor.quitDialog.restartTitle")
          : uiText(`editor.quitDialog.title${quitWord()}`)
      }
      message={unsavedQuitMessage(asked.names, asked.agentsStop, asked.restart)}
      onDismiss={() => answer(false)}
      actions={[
        {
          label: uiText("editor.quitDialog.cancel"),
          role: "cancel",
          onSelect: () => answer(false)
        },
        {
          label: asked.restart
            ? uiText("app.update.restart")
            : uiText(`editor.quitDialog.quit${quitWord()}`),
          role: "destructive",
          actionId: "editor.discard",
          onSelect: () => answer(true)
        }
      ]}
    />
  );
}
