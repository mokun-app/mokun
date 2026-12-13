/**
 * The browser pane's DevTools drawer over IPC: `browserPaneDevtools` reads a
 * tab's console and network rows; `browserPanePick` `row` turns one row into a
 * composer reference (the workbench processor admits it like an element
 * pick). The shaping, redaction and reference text live in
 * `tools/browser-pane/browser-pane-devtools.ts` and `browser-pane-log-reference.ts`.
 */

import type { BrowserPaneHost } from "../../tools/browser-pane/browser-pane-host.js";
import type { LogRowReference } from "../../tools/browser-pane/browser-pane-log-reference.js";
import { asRecordOrEmpty } from "../../utils/unknown-record.js";

function optionalText(value: unknown): string | undefined {
  return typeof value === "string" && value ? value : undefined;
}

export function userDevtools(host: BrowserPaneHost, params: unknown): unknown {
  const input = asRecordOrEmpty(params);
  const tabId = optionalText(input.tabId);
  const cursor = optionalText(input.cursor);
  const answer = host.tools.devtools({
    ...(tabId ? { tabId } : {}),
    ...(cursor ? { cursor } : {}),
    ...(typeof input.limit === "number" ? { limit: input.limit } : {})
  });
  if (!answer.ok) return { success: false, error: answer.error };
  const { ok: _ok, ...rest } = answer;
  return { success: true, ...rest };
}

/** The reference of the row a `browserPanePick` `row` call names, or why there is none. */
export function pickedLogRow(
  host: BrowserPaneHost,
  params: unknown
): { ok: true; reference: LogRowReference } | { ok: false; error: string } {
  const input = asRecordOrEmpty(params);
  const list = input.list;
  const { seq } = input;
  if (
    (list !== "console" && list !== "network") ||
    typeof seq !== "number" ||
    !Number.isInteger(seq)
  ) {
    return { ok: false, error: "list (console or network) and seq are required" };
  }
  const tabId = optionalText(input.tabId);
  return host.tools.logRowReference({ list, seq, ...(tabId ? { tabId } : {}) });
}
