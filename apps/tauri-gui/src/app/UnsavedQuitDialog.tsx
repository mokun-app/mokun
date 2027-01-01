/**
 * The question before a quit or window close that would end the process. The shell asks the webview
 * every time (`tray_set_unsaved`, `tray-unsaved-quit-request`), because only the runtimes know what
 * runs: nothing at stake quits at once, otherwise a dialog names what would be lost, like the Mac's
 * quit alerts. The answer is `tray_quit` or `tray_quit_cancel`.
 */

import type { JSX } from "react";
import { useEffect, useRef, useState } from "react";
import {
  anyChatWorking,
  EMPTY_SESSION_ACTIVITY,
  type SessionActivityMap
} from "../application/session-activity.js";
import { readRunningWork, type RunningWork } from "../domain/running-work.js";
import { createUnsavedBridge, trayBridgeAvailable } from "../infrastructure/tauri/tray-bridge.js";
import type { UnsavedAsk, UnsavedBridge } from "../infrastructure/tauri/tray-bridge.js";
import { probeRunningWork } from "../infrastructure/tauri/workspace-runtimes-bridge.js";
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

/** `running`: what ends, by name. `working`: a chat works, also when no runtime named it. */
interface WorkAtStake {
  running: RunningWork[];
  working: boolean;
}

/** What the quit would lose, as found when the shell asked. */
type Asked = UnsavedAsk & WorkAtStake & { names: string[]; unsaved: boolean };

function runningLine({ kind, name }: RunningWork): string {
  if (kind === "chat" && name.length === 0) return uiText("editor.quitDialog.runs.untitled");
  return uiText(`editor.quitDialog.runs.${kind}`, { name });
}

/** One line each, the rest as a number (Swift `RunningWork.list`). */
function workMessage({ running, restart }: Asked): string {
  const word = quitWord();
  if (running.length === 0) {
    return uiText(
      restart ? "editor.quitDialog.workingRestart" : `editor.quitDialog.working${word}`
    );
  }
  const lines = running.slice(0, NAMED_FILES_LIMIT).map((row) => `• ${runningLine(row)}`);
  if (running.length > NAMED_FILES_LIMIT) lines.push(`+${running.length - NAMED_FILES_LIMIT}`);
  const head = uiText(
    restart ? "editor.quitDialog.runs.stopsRestart" : `editor.quitDialog.runs.stops${word}`
  );
  return [head, ...lines].join("\n");
}

/** Without unsaved edits the running task leads, and the agents that stop follow. */
function askedTexts(asked: Asked): { title: string; message: string; quit: string } {
  const word = quitWord();
  const atStake = asked.working || asked.running.length > 0;
  const work = workMessage(asked);
  if (asked.unsaved) {
    const message = unsavedQuitMessage(asked.names, asked.agentsStop, asked.restart);
    return {
      title: asked.restart
        ? uiText("editor.quitDialog.restartTitle")
        : uiText(`editor.quitDialog.title${word}`),
      message: atStake ? `${message}\n\n${work}` : message,
      quit: asked.restart ? uiText("app.update.restart") : uiText(`editor.quitDialog.quit${word}`)
    };
  }
  const quit = asked.restart
    ? uiText("app.update.restart")
    : uiText(word === "Windows" ? "tray.exit" : "tray.quit");
  if (!atStake) {
    return { title: uiText("tray.quitTitle"), message: uiText("tray.quitMessage"), quit };
  }
  return {
    title: uiText(
      asked.working ? "editor.quitDialog.workingTitle" : "editor.quitDialog.runs.title"
    ),
    message: asked.agentsStop ? `${work}\n\n${uiText("tray.quitTitle")}` : work,
    quit
  };
}

/**
 * The shell asks to quit: pending design drafts are written first. What is left decides: nothing
 * (no buffers, nothing running, no agents to stop) quits at once, otherwise the dialog asks.
 */
async function settleQuit(
  bridge: UnsavedBridge,
  unsaved: GuardedShell["unsaved"],
  findWork: () => Promise<WorkAtStake>,
  request: UnsavedAsk,
  ask: (asked: Asked) => void
): Promise<void> {
  const [work] = await Promise.all([findWork(), unsaved.flush()]);
  const names = unsaved.names();
  const holdsEdits = names.length > 0 || unsaved.flushable();
  if (!holdsEdits && !work.working && work.running.length === 0 && !request.agentsStop) {
    await bridge.quit().catch(() => undefined);
    return;
  }
  ask({ ...request, ...work, names, unsaved: holdsEdits });
}

export function UnsavedQuitDialog({
  mode,
  unsaved,
  activity = EMPTY_SESSION_ACTIVITY,
  probe = probeRunningWork,
  bridge = trayBridgeAvailable() ? createUnsavedBridge() : null
}: {
  mode: ThemeMode;
  unsaved: GuardedShell["unsaved"];
  activity?: SessionActivityMap;
  probe?: () => Promise<unknown>;
  bridge?: UnsavedBridge | null;
}): JSX.Element | null {
  const [asked, setAsked] = useState<Asked | null>(null);
  const inFront = useRef(false);
  inFront.current = anyChatWorking(activity);
  useEffect(() => {
    if (!bridge) return undefined;
    void bridge.setUnsaved(true).catch(() => undefined);
    return () => void bridge.setUnsaved(false).catch(() => undefined);
  }, [bridge]);
  useEffect(() => {
    if (!bridge) return undefined;
    let stop: (() => void) | null = null;
    let disposed = false;
    const findWork = async (): Promise<WorkAtStake> => {
      const running = readRunningWork(await probe().catch(() => []));
      return { running, working: inFront.current || running.some(({ kind }) => kind === "chat") };
    };
    void bridge
      .onQuitRequest((request) => void settleQuit(bridge, unsaved, findWork, request, setAsked))
      .then((unlisten) => {
        if (disposed) unlisten();
        else stop = unlisten;
      })
      .catch(() => undefined);
    return () => {
      disposed = true;
      stop?.();
    };
  }, [bridge, unsaved, probe]);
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
