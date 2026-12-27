/**
 * A failure notice as the runtime finished it: title, summary and icon are
 * `noticeArgs` of the failure row in the UI language, shown as they are. A row
 * without a title stays plain text.
 */

import { isRecord } from "./is-record.js";

export type FailureIcon = "alert" | "offline" | "unloaded";

export interface FailureNotice {
  title: string;
  detail: string | null;
  icon: FailureIcon;
}

interface NoticeRow {
  [key: string]: unknown;
  role?: unknown;
  noticeKind?: unknown;
  noticeArgs?: unknown;
}

/** `NoticeKind` values (runtime `notice-types.ts`) that report a failure. */
const FAILURE_NOTICE_KINDS: ReadonlySet<string> = new Set([
  "run_failed",
  "start_failed",
  "mcp_prompt_failed",
  "compaction_failed"
]);

/** The args of a failure notice row; null for other rows. */
function failureArgs(message: NoticeRow): Record<string, unknown> | null {
  if (message.role !== "system") return null;
  if (typeof message.noticeKind !== "string" || !FAILURE_NOTICE_KINDS.has(message.noticeKind)) {
    return null;
  }
  return isRecord(message.noticeArgs) ? message.noticeArgs : null;
}

export function systemFailureNotice(message: NoticeRow): FailureNotice | null {
  const args = failureArgs(message);
  const title = args?.["title"];
  if (!args || typeof title !== "string" || !title) return null;
  const { summary, icon } = args;
  return {
    title,
    detail: typeof summary === "string" && summary ? summary : null,
    icon: icon === "offline" || icon === "unloaded" ? icon : "alert"
  };
}

/** The failure row of the last turn: the newest one after the last user message. */
export function liveFailureNotice(messages: readonly NoticeRow[]): FailureNotice | null {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const message = messages[i]!;
    if (message.role === "user") return null;
    const notice = systemFailureNotice(message);
    if (notice) return notice;
  }
  return null;
}

/**
 * Whether the last turn's failure row offers Continue: it does unless an answer followed it
 * (`answeredLater` of the row's scope).
 */
export function lastFailureOffersContinue(messages: readonly NoticeRow[]): boolean {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const message = messages[i]!;
    if (message.role === "user" || message.role === "assistant") return false;
    if (systemFailureNotice(message)) return true;
  }
  return false;
}

/** Where the runtime says a provider failure is fixed (`remedy` of a failure notice or a refused send). */
export type ProviderRemedy = "open_providers" | "pick_model";

/** An unknown value is no remedy, so a newer runtime never shows a dead button. */
export function readProviderRemedy(value: unknown): ProviderRemedy | null {
  return value === "open_providers" || value === "pick_model" ? value : null;
}

/** The remedy of a failure notice row; none for other rows and for notices stored before the field existed. */
export function systemFailureRemedy(message: NoticeRow): ProviderRemedy | null {
  return readProviderRemedy(failureArgs(message)?.["remedy"]);
}
