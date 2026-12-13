/**
 * The in-app updater's voice in the UI. The shell checks on its own; once a
 * new version is staged the person gets a toast with Restart, and Help ›
 * Check for updates turns into Help › Restart to update for as long as the
 * update waits (a toast leaves after a few seconds). A manual check also
 * reports "up to date" and failures, which the background check keeps quiet.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { showToast } from "../application/toast-store.js";
import type { AppCommand } from "../application/app-menu-model.js";
import {
  appUpdateStatus,
  checkForAppUpdate,
  listenAppUpdate,
  restartToUpdate,
  type AppUpdateReport
} from "../infrastructure/tauri/app-update.js";
import { uiText } from "../i18n/ui-text.js";

export interface AppUpdate {
  checkForUpdates: () => void;
  restart: () => void;
  /** Shown version of a staged update waiting for a restart, else null. */
  readyVersion: string | null;
}

function announceReady(version: string): void {
  showToast(uiText("app.update.ready", { version }), {
    isError: false,
    action: { title: uiText("app.update.restart"), run: () => void restartToUpdate() }
  });
}

/** What a manual check tells the person (the background check stays quiet except for "ready"). */
function manualOutcome(report: AppUpdateReport): void {
  const status = report.status;
  if (status.state === "ready") announceReady(status.version);
  else if (status.state === "upToDate")
    showToast(uiText("app.update.upToDate"), { isError: false });
  else if (status.state === "downloading")
    showToast(uiText("app.update.downloading", { version: status.version }), { isError: false });
  else if (status.state === "failed")
    showToast(uiText("app.update.failed", { reason: status.message }), { isError: true });
}

const readyOf = (report: AppUpdateReport): string | null =>
  report.status.state === "ready" ? report.status.version : null;

export function useAppUpdate(enabled: boolean): AppUpdate {
  const [readyVersion, setReadyVersion] = useState<string | null>(null);
  const announced = useRef("");
  useEffect(() => {
    if (!enabled) return;
    let unlisten: (() => void) | undefined;
    let live = true;
    void appUpdateStatus().then((report) => {
      if (live) setReadyVersion(readyOf(report));
    });
    void listenAppUpdate((report) => {
      const ready = readyOf(report);
      setReadyVersion(ready);
      if (ready === null || announced.current === ready) return;
      announced.current = ready;
      announceReady(ready);
    }).then((stop) => {
      if (live) unlisten = stop;
      else stop();
    });
    return () => {
      live = false;
      unlisten?.();
    };
  }, [enabled]);
  const checkForUpdates = useCallback(() => {
    void checkForAppUpdate()
      .then((report) => {
        const ready = readyOf(report);
        setReadyVersion(ready);
        if (ready !== null) announced.current = ready;
        manualOutcome(report);
      })
      .catch((error: unknown) =>
        showToast(uiText("app.update.failed", { reason: String(error) }), { isError: true })
      );
  }, []);
  const restart = useCallback(() => void restartToUpdate(), []);
  return { checkForUpdates, restart, readyVersion };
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
