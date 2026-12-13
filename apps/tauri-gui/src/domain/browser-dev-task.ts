/**
 * The shell task of the chat that serves a dev address which failed to load
 * (runtime `BrowserPaneLoadError.task`) and the answers of the calls around it.
 */

import { isRecord } from "./is-record.js";

export interface BrowserDevTaskView {
  taskId: string;
  command: string;
  status: "running" | "exited";
  exitCode?: number;
  signal?: string;
  /** Last output lines, oldest first. */
  log: string[];
}

export function readBrowserDevTask(value: unknown): BrowserDevTaskView | undefined {
  if (!isRecord(value) || typeof value.taskId !== "string" || !value.taskId) return undefined;
  const task: BrowserDevTaskView = {
    taskId: value.taskId,
    command: typeof value.command === "string" ? value.command : "",
    status: value.status === "exited" ? "exited" : "running",
    log: Array.isArray(value.log) ? value.log.filter((l): l is string => typeof l === "string") : []
  };
  if (typeof value.exitCode === "number") task.exitCode = value.exitCode;
  if (typeof value.signal === "string" && value.signal) task.signal = value.signal;
  return task;
}

export type RestartTaskAnswer = { ok: true } | { ok: false; reason: string };

/** A `browserPaneRestartTask` answer. */
export function readRestartTaskAnswer(value: unknown, fallbackReason: string): RestartTaskAnswer {
  if (isRecord(value) && value.success === true) return { ok: true };
  const reason = isRecord(value) && typeof value.error === "string" ? value.error : "";
  return { ok: false, reason: reason || fallbackReason };
}

/** A `browserPaneDevOrigins` answer for one address: is it a page of one of this chat's dev servers? */
export function readIsDevOrigin(value: unknown): boolean {
  return isRecord(value) && value.success === true && value.isDevOrigin === true;
}
