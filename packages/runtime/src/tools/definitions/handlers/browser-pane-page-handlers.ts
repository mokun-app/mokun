/** The `browser` actions that move between pages and tabs, or read what a page shows and logs. */

import { asScalarString } from "../../../utils/unknown-record.js";
import { truncate } from "../../../utils/text-utils.js";
import { resolveTabRef } from "../../browser-pane/browser-pane-call.js";
import type { BrowserPaneCall } from "../../browser-pane/browser-pane-call.js";
import type { BrowserPaneHost } from "../../browser-pane/browser-pane-host.js";
import type { BrowserPaneNavigateOptions } from "../../browser-pane/browser-pane-navigation.js";
import { NO_PAGE_ERROR } from "../../browser-pane/browser-pane-tabs.js";
import { normalizeBrowserPaneUrl } from "../../browser-pane/browser-pane-url.js";
import { isPrivateNavigationApproved } from "../../approval/private-navigation.js";
import { BROWSER_PANE_READ_DEFAULT } from "../../browser-pane/browser-pane-diagnostics.js";
import { closedDetail, connectFailure, openElsewhere } from "./browser-pane-connection-answer.js";
import {
  failure,
  respond,
  tabList,
  type BrowserPaneToolDeps
} from "./browser-pane-handler-shared.js";

const DEVELOPER_MODE_OFF =
  "Browser developer mode is off. The console, network and evaluate actions work only after the user turns on Settings › Web & browser › Browser pane › Developer mode; do not retry until they have.";

const EVALUATE_RESULT_MAX_CHARS = 8_000;

/** Most recent `max` entries (the default window when unset); a non-positive cap is treated as unset. */
function limitEntries(entries: readonly unknown[], max: number | undefined): readonly unknown[] {
  const count = max === undefined || max < 1 ? BROWSER_PANE_READ_DEFAULT : Math.floor(max);
  return entries.slice(-count);
}

/** `evaluate`'s value as JSON text, capped so a large object cannot flood the turn. */
function serializeEvaluateValue(value: unknown): string {
  if (value === undefined) return "";
  let text: string;
  try {
    text = JSON.stringify(value) ?? "";
  } catch {
    text = asScalarString(value, "[unserializable]");
  }
  return truncate(text, EVALUATE_RESULT_MAX_CHARS);
}

const UPDATED_PAGE_HINT = "Call snapshot to see the updated page.";

export async function tabAction(
  call: Extract<BrowserPaneCall, { action: "switch_tab" | "close_tab" }>,
  host: BrowserPaneHost
): Promise<string> {
  const { action } = call;
  const tabs = host.state()?.tabs ?? [];
  if (tabs.length === 0) return failure(action, NO_PAGE_ERROR);
  const tab = resolveTabRef(tabs, call.tabRef);
  if (!tab) {
    return JSON.stringify({
      success: false,
      action,
      error:
        "No tab matches. Pass value as a tab id, a 0-based position, or title text from this list.",
      tabs: tabList(host)
    });
  }
  const result =
    action === "switch_tab"
      ? await host.selectTab(tab.id, "agent")
      : await host.closeTab(tab.id, "agent");
  return respond(action, result, { tabs: tabList(host), hint: UPDATED_PAGE_HINT });
}

/**
 * How the agent's opening of `url` is allowed: the files it may read, and — for a
 * device on the user's network the permission plane approved for this call —
 * trust in that host. A private host with no approval stays refused by the pane.
 */
function openOptions(
  deps: BrowserPaneToolDeps,
  url: string | undefined
): BrowserPaneNavigateOptions {
  const workspaceRoot = deps.workspaceRoot;
  const normalized = url
    ? normalizeBrowserPaneUrl(url, "agent", workspaceRoot ? { workspaceRoot } : {})
    : undefined;
  const approved = normalized?.ok === true && isPrivateNavigationApproved(normalized.url);
  return {
    ...(deps.resolveLocalFile ? { resolveLocalFile: deps.resolveLocalFile } : {}),
    ...(workspaceRoot ? { workspaceRoot } : {}),
    ...(approved ? { trustPrivateHost: true } : {})
  };
}

/** `snapshot` and `read_text`: what the page shows, as structure or as text. */
export async function runPageReadAction(
  call: Extract<BrowserPaneCall, { action: "snapshot" | "read_text" }>,
  host: BrowserPaneHost
): Promise<string> {
  const { action } = call;
  if (call.action === "read_text") {
    const read = await host.agent.readText(
      call.maxChars !== undefined ? { maxChars: call.maxChars } : {}
    );
    return JSON.stringify({
      success: true,
      action,
      url: read.url,
      title: read.title,
      text: read.text,
      truncated: read.truncated
    });
  }
  const snap = await host.agent.snapshot({
    ...(call.target ? { target: call.target } : {}),
    ...(call.depth !== undefined ? { depth: call.depth } : {})
  });
  return JSON.stringify({
    success: true,
    action,
    url: snap.url,
    title: snap.title,
    snapshot: snap.snapshot
  });
}

/** `console` and `network`: the newest entries of the page's log, behind developer mode. */
export async function runLogAction(
  call: Extract<BrowserPaneCall, { action: "console" | "network" }>,
  host: BrowserPaneHost
): Promise<string> {
  const { action } = call;
  if (!host.developerMode()) return failure(action, DEVELOPER_MODE_OFF);
  const log = action === "console" ? await host.agent.consoleLog() : await host.agent.networkLog();
  return JSON.stringify({
    success: true,
    action,
    url: log.url,
    title: log.title,
    count: log.entries.length,
    entries: limitEntries(log.entries, call.max)
  });
}

/** `evaluate`, off the main switch: gated by developer mode and serialized with a cap. */
export async function runEvaluateAction(
  call: Extract<BrowserPaneCall, { action: "evaluate" }>,
  host: BrowserPaneHost
): Promise<string> {
  const { action } = call;
  if (!host.developerMode()) return failure(action, DEVELOPER_MODE_OFF);
  if (call.expression === undefined) return failure(action, "evaluate needs an expression.");
  const result = await host.agent.evaluate(call.expression);
  if (!result.ok) {
    return JSON.stringify({
      success: false,
      action,
      error: result.error ?? "The expression failed."
    });
  }
  if (result.value === undefined) {
    return JSON.stringify({
      success: true,
      action,
      result: "",
      note: "The script produced no value. Make the last statement an expression, e.g. JSON.stringify(found), to read something back."
    });
  }
  return JSON.stringify({ success: true, action, result: serializeEvaluateValue(result.value) });
}

/** Page-moving actions: navigate, history, tabs and close. */
export async function runNavigationAction(
  call: Extract<
    BrowserPaneCall,
    { action: "navigate" | "back" | "forward" | "reload" | "tabs" | "new_tab" | "close" }
  >,
  host: BrowserPaneHost,
  deps: BrowserPaneToolDeps
): Promise<string> {
  const { action } = call;
  switch (call.action) {
    case "navigate":
      if (!call.url) return failure(action, "navigate needs a url.");
      return respond(action, await host.navigate(call.url, "agent", openOptions(deps, call.url)));
    case "back":
      return respond(action, await host.back("agent"));
    case "forward":
      return respond(action, await host.forward("agent"));
    case "reload":
      return respond(action, await host.reload("agent"));
    case "tabs": {
      const refused = await connectFailure(host, call.browser);
      if (refused) return failure(action, refused);
      const state = host.state();
      const elsewhere = state ? "" : openElsewhere(deps).trim();
      return JSON.stringify({
        success: true,
        action,
        url: state?.url ?? "",
        title: state?.title ?? "",
        tabs: tabList(host),
        ...(elsewhere ? { note: elsewhere } : {})
      });
    }
    case "new_tab":
      return respond(action, await host.newTab(call.url, "agent", openOptions(deps, call.url)), {
        tabs: tabList(host)
      });
    case "close":
      await host.close();
      return JSON.stringify({
        success: true,
        action,
        url: "",
        title: "",
        detail: closedDetail(host)
      });
  }
}
