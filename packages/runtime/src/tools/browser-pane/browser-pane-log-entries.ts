/**
 * The console and network entries the pane reports, and how a CDP console,
 * exception or browser-log event becomes one.
 */

import { truncate } from "../../utils/text-utils.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { asRecord, asScalarString } from "../../utils/unknown-record.js";
import { capBrowserPaneUrl } from "./browser-pane-url-redaction.js";

export interface BrowserPaneLogEntry {
  kind: "console" | "log" | "exception";
  /** Console API type (`log`, `error`, …) or CDP log level (`error`, `warning`, …, `info`). */
  level: string;
  text: string;
  /** Receipt time in epoch ms (CDP timestamps are not comparable across domains). */
  at: number;
  url?: string;
  line?: number;
  /** Origin of the subframe that wrote it; absent for the main frame. */
  frame?: string;
}

export interface BrowserPaneNetworkEntry {
  method: string;
  url: string;
  at: number;
  /** Resource type (`Document`, `XHR`, `Fetch`, `Script`, …). */
  type?: string;
  status?: number;
  ok?: boolean;
  mimeType?: string;
  durationMs?: number;
  /** Request-level failure text (blocked, aborted, DNS, …); absent when it completed. */
  failed?: string;
  /** Origin of the subframe that made the request; absent for the main frame. */
  frame?: string;
}

/**
 * Per-entry text cap; a page can log an unbounded string in one call.
 * @provenance cap
 */
export const BROWSER_PANE_ENTRY_TEXT_MAX = 2_000;
function capEntryText(text: string): string {
  return truncate(text.trim(), BROWSER_PANE_ENTRY_TEXT_MAX);
}

/** A RemoteObject as one printable string (console args, evaluate result). */
export function remoteObjectText(remote: unknown): string {
  const object = asRecord(remote);
  if (!object) return "";
  if ("value" in object) {
    const { value } = object;
    if (value === null) return "null";
    if (typeof value === "string") return value;
    if (typeof value === "object") {
      try {
        return JSON.stringify(value);
      } catch (error) {
        noteSuppressedError("browser-pane-diagnostics.remoteObjectText", error, "probe");
        return "[unserializable]";
      }
    }
    return asScalarString(value, "undefined");
  }
  if (typeof object.unserializableValue === "string") return object.unserializableValue;
  if (typeof object.description === "string") return object.description;
  if (typeof object.type === "string") return `<${object.type}>`;
  return "";
}

function firstCallFrame(stackTrace: unknown): { url?: string; line?: number } {
  const frames = asRecord(stackTrace)?.callFrames;
  const first = Array.isArray(frames) ? asRecord(frames[0]) : undefined;
  if (!first) return {};
  const url = typeof first.url === "string" && first.url ? capBrowserPaneUrl(first.url) : undefined;
  const line = typeof first.lineNumber === "number" ? first.lineNumber : undefined;
  return { ...(url ? { url } : {}), ...(line !== undefined ? { line } : {}) };
}

export function consoleEntryFromEvent(event: Record<string, unknown>): BrowserPaneLogEntry {
  const args = Array.isArray(event.args) ? event.args : [];
  const text = args.map(remoteObjectText).filter(Boolean).join(" ");
  const level = typeof event.type === "string" ? event.type : "log";
  return {
    kind: "console",
    level,
    text: capEntryText(text),
    at: Date.now(),
    ...firstCallFrame(event.stackTrace)
  };
}

export function exceptionEntryFromEvent(event: Record<string, unknown>): BrowserPaneLogEntry {
  const details = asRecord(event.exceptionDetails) ?? {};
  const exception = asRecord(details.exception);
  const description =
    exception && typeof exception.description === "string" ? exception.description : "";
  const text =
    description || (typeof details.text === "string" ? details.text : "Uncaught exception");
  const url =
    typeof details.url === "string" && details.url ? capBrowserPaneUrl(details.url) : undefined;
  const line = typeof details.lineNumber === "number" ? details.lineNumber + 1 : undefined;
  return {
    kind: "exception",
    level: "error",
    text: capEntryText(text),
    at: Date.now(),
    ...(url ? { url } : {}),
    ...(line !== undefined ? { line } : {})
  };
}

export function logEntryFromEvent(event: Record<string, unknown>): BrowserPaneLogEntry | undefined {
  const entry = asRecord(event.entry);
  if (!entry) return undefined;
  const text = typeof entry.text === "string" ? entry.text : "";
  if (!text) return undefined;
  const level = typeof entry.level === "string" ? entry.level : "info";
  const url = typeof entry.url === "string" && entry.url ? capBrowserPaneUrl(entry.url) : undefined;
  const line = typeof entry.lineNumber === "number" ? entry.lineNumber : undefined;
  return {
    kind: "log",
    level,
    text: capEntryText(text),
    at: Date.now(),
    ...(url ? { url } : {}),
    ...(line !== undefined ? { line } : {})
  };
}
