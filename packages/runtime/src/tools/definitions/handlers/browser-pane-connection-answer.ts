/**
 * What a `browser` answer says about the browser itself: whether Mokun is
 * connected to the user's own one, what they shared there, and where a page is
 * open when the call looked in the wrong place. An empty list or "no page"
 * without that reads like a fact about a browser nobody asked.
 */

import type { BrowserPaneCall } from "../../browser-pane/browser-pane-call.js";
import type { BrowserPaneHost } from "../../browser-pane/browser-pane-host.js";
import { NO_PAGE_ERROR } from "../../browser-pane/browser-pane-tabs.js";
import {
  BROWSER_PANE_DEVELOPER_ACTIONS,
  type BrowserPaneToolAction
} from "../browser-pane-tools.js";
import {
  failure,
  splitResponse,
  tabList,
  type BrowserPaneToolDeps
} from "./browser-pane-handler-shared.js";

/** Actions that work, or have their own answer, while no page is open. */
const PAGELESS_ACTIONS: ReadonlySet<BrowserPaneToolAction> = new Set<BrowserPaneToolAction>([
  "navigate",
  "new_tab",
  "tabs",
  "close",
  "batch",
  "run_workflow",
  "record_start",
  "record_stop",
  "list_workflows",
  "downloads"
]);

/** Looking at a page. These connect by themselves; an action on a page waits until its page was judged. */
const LOOKING_ACTIONS: ReadonlySet<BrowserPaneToolAction> = new Set<BrowserPaneToolAction>([
  "snapshot",
  "read_text",
  "find",
  "screenshot"
]);

/** The call acts on a page and none is open. */
export function lacksPage(call: BrowserPaneCall, host: BrowserPaneHost): boolean {
  if (PAGELESS_ACTIONS.has(call.action) || host.isOpen()) return false;
  // Switched-off developer actions name the setting, whatever is open.
  return !BROWSER_PANE_DEVELOPER_ACTIONS.includes(call.action) || host.developerMode();
}

/**
 * Connects to the user's browser when it is not, to the one called `browser`
 * when the call names it; the sentence why not, or undefined.
 */
export async function connectFailure(
  host: BrowserPaneHost,
  browser?: string
): Promise<string | undefined> {
  const { connection } = host.engine;
  if (!connection) return undefined;
  if (browser) {
    const choice = await connection.choose(browser);
    if ("refusal" in choice) return choice.refusal;
    if (choice.moves && host.isOpen()) await host.close();
  }
  if (host.isOpen()) return undefined;
  const opened = await host.newTab(undefined, "agent");
  return opened.ok ? undefined : (opened.error ?? "The browser did not connect.");
}

/** Where a page is open instead, for a call that named the other browser. */
export function openElsewhere(deps: BrowserPaneToolDeps): string {
  const other = deps.otherBrowser?.();
  if (!other?.isOpen()) return "";
  return other.engine.connection
    ? ' A page is open in the user\'s own browser: pass engine "chrome" to act there.'
    : " A page is open in the browser pane: leave engine out to act there.";
}

/**
 * The answer to a call without a page. In the user's browser a look connects
 * and reports what is there; it reads nothing yet, because the permission
 * rules judged the call before that page was known. Anything else only says
 * how to connect.
 */
export async function answerWithoutPage(
  call: BrowserPaneCall,
  host: BrowserPaneHost,
  deps: BrowserPaneToolDeps
): Promise<string> {
  const { action } = call;
  const { connection } = host.engine;
  if (!connection) return failure(action, NO_PAGE_ERROR + openElsewhere(deps));
  if (!LOOKING_ACTIONS.has(action)) {
    return failure(
      action,
      `Mokun is not connected to the user's own browser, so nothing was done. Call tabs with engine "chrome" first: it connects and lists the tabs they shared.${openElsewhere(deps)}`
    );
  }
  const refused = await connectFailure(host);
  if (refused) return failure(action, refused + openElsewhere(deps));
  const next = host.holdsBorrowedTab()
    ? `Call ${action} again to look at the active tab.`
    : "The only tab is blank.";
  return JSON.stringify({
    success: false,
    action,
    error: `Mokun connected to ${connection.browser ?? "the user's browser"} just now, so nothing was read yet. ${next}`,
    tabs: tabList(host)
  });
}

/** What `close` did: the pane's browser ends, the user's own only loses Mokun. */
export function closedDetail(host: BrowserPaneHost): string {
  const { connection } = host.engine;
  if (!connection) return "The browser is closed.";
  return connection.connects === 0
    ? "There was no connection to the user's own browser."
    : `Disconnected from ${connection.browser}. Every tab stays open there.`;
}

function connectionNote(host: BrowserPaneHost, isNew: boolean): string | undefined {
  const connection = host.engine.connection!;
  if (connection.state === "connection_ended") {
    return "The connection ended. Call tabs to connect again; tabs the user shared have to be shared anew.";
  }
  const { others } = connection;
  const elsewhere = others.length
    ? ` The extension is also in ${others.join(", ")}: to work there instead, call tabs with value "${others[0]}".`
    : "";
  if (connection.state !== "connected") return elsewhere.trim() || undefined;
  const renewed =
    isNew && connection.connects > 1
      ? "This is a new connection: tabs from the earlier one are no longer shared. "
      : "";
  const alone = host.holdsBorrowedTab()
    ? ""
    : `The user has shared no tab; only Mokun's own are listed. For a page they already have open, ask them to right-click its tab in ${connection.browser} and add it to the orange tab group "${connection.tabGroup}" (so far that group holds only Mokun's own tab; a grey one is from an ended connection), then call tabs again. The browser's own pages and its extension store cannot be shared. For any other page, use navigate.`;
  return (renewed + alone + elsewhere).trim() || undefined;
}

/**
 * The answer with the connection in its JSON head: on `tabs`, on the first
 * answer of a new connection, and whenever there is none.
 */
export function withConnection(
  response: string,
  call: BrowserPaneCall,
  host: BrowserPaneHost,
  connectsBefore: number
): string {
  const { connection } = host.engine;
  if (!connection || call.action === "close") return response;
  const isNew = connection.connects !== connectsBefore;
  if (call.action !== "tabs" && !isNew && connection.state === "connected") return response;
  const { json, tail } = splitResponse(response);
  if (!json) return response;
  const note = connectionNote(host, isNew);
  const field = {
    state: connection.state,
    ...(connection.browser ? { browser: connection.browser } : {}),
    ...(note ? { note } : {})
  };
  const tabs = isNew && !json.tabs ? { tabs: tabList(host) } : {};
  return `${JSON.stringify({ ...json, ...tabs, connection: field })}${tail}`;
}
