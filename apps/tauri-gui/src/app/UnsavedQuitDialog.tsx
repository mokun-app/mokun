/**
 * The question the shell puts before a quit or window close while editor buffers hold edits or a
 * task runs (`tray_set_unsaved`, `tray-unsaved-quit-request`). It names what would be lost, like the
 * Mac's quit alerts, and answers the shell with `tray_quit` or `tray_quit_cancel`.
 */

import type { JSX } from "react";
import { useEffect, useState } from "react";
import {
  EMPTY_SESSION_ACTIVITY,
  type SessionActivityMap
} from "../application/session-activity.js";
import { createUnsavedBridge, trayBridgeAvailable } from "../infrastructure/tauri/tray-bridge.js";
import type { UnsavedAsk, UnsavedBridge } from "../infrastructure/tauri/tray-bridge.js";
import { uiText } from "../i18n/ui-text.js";
import { currentUiPlatform } from "../ui/ui-platform.js";
import { AlertDialog } from "../ui/primitives/AlertDialog.js";
import type { ThemeMode } from "../ui/theme/tokens.js";
import type { GuardedShell } from "./use-guarded-shell.js";
import { useWorkUnderWay } from "./use-work-under-way.js";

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

/** What the quit would lose, as found when the shell asked. */
type Asked = UnsavedAsk & { names: string[]; unsaved: boolean; working: boolean };

/** Without unsaved edits the running task leads, and the agents that stop follow. */
function askedTexts(asked: Asked): { title: string; message: string; quit: string } {
  const word = quitWord();
  const working = uiText(
    asked.restart ? "editor.quitDialog.workingRestart" : `editor.quitDialog.working${word}`
  );
  if (asked.unsaved) {
    const message = unsavedQuitMessage(asked.names, asked.agentsStop, asked.restart);
    return {
      title: asked.restart
        ? uiText("editor.quitDialog.restartTitle")
        : uiText(`editor.quitDialog.title${word}`),
      message: asked.working ? `${message}\n\n${working}` : message,
      quit: asked.restart ? uiText("app.update.restart") : uiText(`editor.quitDialog.quit${word}`)
    };
  }
  const quit = asked.restart
    ? uiText("app.update.restart")
    : uiText(word === "Windows" ? "tray.exit" : "tray.quit");
  if (!asked.working) {
    return { title: uiText("tray.quitTitle"), message: uiText("tray.quitMessage"), quit };
  }
  return {
    title: uiText("editor.quitDialog.workingTitle"),
    message: asked.agentsStop ? `${working}\n\n${uiText("tray.quitTitle")}` : working,
    quit
  };
}

/**
 * The shell asks to quit: pending design drafts are written first. What is left decides: nothing
 * (no buffers, no task, no agents to stop) quits at once, otherwise the dialog asks.
 */
async function settleQuit(
  bridge: UnsavedBridge,
  unsaved: GuardedShell["unsaved"],
  recheckWork: () => Promise<boolean>,
  request: UnsavedAsk,
  ask: (asked: Asked) => void
): Promise<void> {
  const [working] = await Promise.all([recheckWork(), unsaved.flush()]);
  const names = unsaved.names();
  const holdsEdits = names.length > 0 || unsaved.flushable();
  if (!holdsEdits && !working && !request.agentsStop) {
    await bridge.quit().catch(() => undefined);
    return;
  }
  ask({ ...request, names, unsaved: holdsEdits, working });
}

export function UnsavedQuitDialog({
  mode,
  unsaved,
  activity = EMPTY_SESSION_ACTIVITY,
  workspaceRoot = "",
  bridge = trayBridgeAvailable() ? createUnsavedBridge() : null
}: {
  mode: ThemeMode;
  unsaved: GuardedShell["unsaved"];
  activity?: SessionActivityMap;
  workspaceRoot?: string;
  bridge?: UnsavedBridge | null;
}): JSX.Element | null {
  const [asked, setAsked] = useState<Asked | null>(null);
  const { working, recheck } = useWorkUnderWay(activity, workspaceRoot);
  useEffect(() => {
    if (!bridge) return undefined;
    const sync = (): void =>
      void bridge
        .setUnsaved(working || unsaved.names().length > 0 || unsaved.flushable())
        .catch(() => undefined);
    sync();
    return unsaved.subscribe(sync);
  }, [bridge, unsaved, working]);
  useEffect(() => {
    if (!bridge) return undefined;
    let stop: (() => void) | null = null;
    let disposed = false;
    void bridge
      .onQuitRequest((request) => void settleQuit(bridge, unsaved, recheck, request, setAsked))
      .then((unlisten) => {
        if (disposed) unlisten();
        else stop = unlisten;
      })
      .catch(() => undefined);
    return () => {
      disposed = true;
      stop?.();
    };
  }, [bridge, unsaved, recheck]);
  if (!bridge || asked === null) return null;
  const answer = (quit: boolean): void => {
    setAsked(null);
    void (quit ? bridge.quit() : bridge.cancelQuit()).catch(() => undefined);
  };
  const texts = askedTexts(asked);
  return (
    <AlertDialog
      mode={mode}
      title={texts.title}
      message={texts.message}
      onDismiss={() => answer(false)}
      actions={[
        {
          label: uiText("editor.quitDialog.cancel"),
          role: "cancel",
          onSelect: () => answer(false)
        },
        {
          label: texts.quit,
          role: "destructive",
          actionId: "editor.discard",
          onSelect: () => answer(true)
        }
      ]}
    />
  );
}
