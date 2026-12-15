/**
 * In-app updater bridge (`src-tauri/src/app_update.rs`). The shell checks,
 * downloads and stages updates on its own; the webview only shows the state
 * and asks for a check or a restart. Non-Tauri environments report
 * `unsupported`.
 */

import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { isTauriRuntime } from "./tauri-transport.js";
import { isRecord } from "../../domain/is-record.js";

export type AppUpdateStatus =
  | { state: "unsupported" | "idle" | "checking" | "upToDate" }
  | { state: "downloading"; version: string; done: number; total: number }
  /** `notes`: the release's Markdown changelog, null when its manifest has none. */
  | { state: "ready"; version: string; notes: string | null }
  | { state: "failed"; message: string };

export interface AppUpdateReport {
  current: string;
  status: AppUpdateStatus;
}

const UPDATE_EVENT = "mokun://app-update";
const UNSUPPORTED: AppUpdateReport = { current: "", status: { state: "unsupported" } };

function notes(status: Record<string, unknown>): string | null {
  return typeof status.notes === "string" && status.notes.trim() !== "" ? status.notes : null;
}

export function readAppUpdateReport(value: unknown): AppUpdateReport {
  if (!isRecord(value) || !isRecord(value.status)) return UNSUPPORTED;
  const current = typeof value.current === "string" ? value.current : "";
  const status = value.status;
  const text = (key: string): string => (typeof status[key] === "string" ? status[key] : "");
  const count = (key: string): number => (typeof status[key] === "number" ? status[key] : 0);
  switch (status.state) {
    case "idle":
    case "checking":
    case "upToDate":
    case "unsupported":
      return { current, status: { state: status.state } };
    case "downloading":
      return {
        current,
        status: {
          state: "downloading",
          version: text("version"),
          done: count("done"),
          total: count("total")
        }
      };
    case "ready":
      return {
        current,
        status: { state: "ready", version: text("version"), notes: notes(status) }
      };
    case "failed":
      return { current, status: { state: "failed", message: text("message") } };
    default:
      return UNSUPPORTED;
  }
}

export async function appUpdateStatus(): Promise<AppUpdateReport> {
  if (!isTauriRuntime()) return UNSUPPORTED;
  return readAppUpdateReport(await invoke<unknown>("app_update_status"));
}

export async function checkForAppUpdate(): Promise<AppUpdateReport> {
  if (!isTauriRuntime()) return UNSUPPORTED;
  return readAppUpdateReport(await invoke<unknown>("app_update_check"));
}

/** Quits; the install's setup program starts the new version. */
export async function restartToUpdate(): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("app_update_restart");
}

export async function listenAppUpdate(
  onReport: (report: AppUpdateReport) => void
): Promise<() => void> {
  if (!isTauriRuntime()) return () => {};
  return listen<unknown>(UPDATE_EVENT, (event) => onReport(readAppUpdateReport(event.payload)));
}
