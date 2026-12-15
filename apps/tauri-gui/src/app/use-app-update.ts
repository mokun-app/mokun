/**
 * The in-app updater's voice in the UI. The shell checks on its own; once a
 * new version is staged the person is told, and Help › Check for updates
 * turns into Help › Restart to update for as long as the update waits (a
 * toast leaves after a few seconds). A manual check also reports "up to date"
 * and failures, which the background check keeps quiet.
 *
 * One mechanism for "ready": an update with release notes opens the notes
 * dialog (the toast offers "What's new", a manual check and the menu open it
 * directly); one without restarts straight away.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { dismissToast, showToast } from "../application/toast-store.js";
import type { AppCommand } from "../application/app-menu-model.js";
import {
  appUpdateStatus,
  checkForAppUpdate,
  listenAppUpdate,
  restartToUpdate,
  type AppUpdateReport
} from "../infrastructure/tauri/app-update.js";
import { uiText } from "../i18n/ui-text.js";

export interface ReadyUpdate {
  /** Shown version of a staged update waiting for a restart. */
  version: string;
  notes: string | null;
}

export interface AppUpdate {
  checkForUpdates: () => void;
  /** Help › Restart to update: the notes dialog when there are notes, else a restart. */
  restart: () => void;
  /** The staged update waiting for a restart, else null. */
  ready: ReadyUpdate | null;
  notesOpen: boolean;
  closeNotes: () => void;
  /** The dialog's Restart. */
  restartNow: () => void;
}

const readyOf = (report: AppUpdateReport): ReadyUpdate | null =>
  report.status.state === "ready"
    ? { version: report.status.version, notes: report.status.notes }
    : null;

function useReadyAnnouncer(setNotesOpen: (open: boolean) => void) {
  // A manual check that stages an update raises the toast first: the dialog replaces it.
  const openNotes = useCallback(() => {
    dismissToast();
    setNotesOpen(true);
  }, [setNotesOpen]);
  const announce = useCallback(
    (ready: ReadyUpdate) => {
      const hasNotes = ready.notes !== null;
      showToast(uiText("app.update.ready", { version: ready.version }), {
        isError: false,
        action: {
          title: uiText(hasNotes ? "app.update.whatsNew" : "app.update.restart"),
          run: hasNotes ? openNotes : () => void restartToUpdate()
        }
      });
    },
    [openNotes]
  );
  return useMemo(() => ({ announce, openNotes }), [announce, openNotes]);
}

/** What a manual check tells the person (the background check stays quiet except for "ready"). */
function manualOutcome(
  report: AppUpdateReport,
  ready: ReadyUpdate | null,
  show: { announce: (ready: ReadyUpdate) => void; openNotes: () => void }
): void {
  const status = report.status;
  if (ready !== null) {
    if (ready.notes !== null) show.openNotes();
    else show.announce(ready);
  } else if (status.state === "upToDate")
    showToast(uiText("app.update.upToDate"), { isError: false });
  else if (status.state === "downloading")
    showToast(uiText("app.update.downloading", { version: status.version }), { isError: false });
  else if (status.state === "failed")
    showToast(uiText("app.update.failed", { reason: status.message }), { isError: true });
}

export function useAppUpdate(enabled: boolean): AppUpdate {
  const [ready, setReady] = useState<ReadyUpdate | null>(null);
  const [notesOpen, setNotesOpen] = useState(false);
  const announced = useRef("");
  const show = useReadyAnnouncer(setNotesOpen);
  const { announce } = show;
  useEffect(() => {
    if (!enabled) return;
    let unlisten: (() => void) | undefined;
    let live = true;
    void appUpdateStatus().then((report) => {
      if (live) setReady(readyOf(report));
    });
    void listenAppUpdate((report) => {
      const next = readyOf(report);
      setReady(next);
      if (next === null || announced.current === next.version) return;
      announced.current = next.version;
      announce(next);
    }).then((stop) => {
      if (live) unlisten = stop;
      else stop();
    });
    return () => {
      live = false;
      unlisten?.();
    };
  }, [enabled, announce]);
  const checkForUpdates = useCallback(() => {
    void checkForAppUpdate()
      .then((report) => {
        const next = readyOf(report);
        setReady(next);
        if (next !== null) announced.current = next.version;
        manualOutcome(report, next, show);
      })
      .catch((error: unknown) =>
        showToast(uiText("app.update.failed", { reason: String(error) }), { isError: true })
      );
  }, [show]);
  const restartNow = useCallback(() => void restartToUpdate(), []);
  const restart = ready?.notes ? show.openNotes : restartNow;
  const closeNotes = useCallback(() => setNotesOpen(false), []);
  return {
    checkForUpdates,
    restart,
    ready,
    notesOpen: notesOpen && ready !== null,
    closeNotes,
    restartNow
  };
}

/** The app menu's command plane plus the two update commands this hook answers. */
export function withUpdateCommands(
  dispatch: (command: AppCommand) => void,
  update: Pick<AppUpdate, "checkForUpdates" | "restart">
): (command: AppCommand) => void {
  return (command) => {
    if (command === "check-for-updates") update.checkForUpdates();
    else if (command === "restart-to-update") update.restart();
    else dispatch(command);
  };
}
