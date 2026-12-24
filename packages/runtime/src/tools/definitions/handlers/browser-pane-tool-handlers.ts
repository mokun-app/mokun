/**
 * `browser` tool: the agent's side of the persistent browser pane. The call
 * plan (`resolveBrowserPaneCall`, shared with the approval dialog) is mapped
 * onto `BrowserPaneHost` and answered with compact JSON. Screenshots ride the
 * tool-vision marker plane (`appendToolVisionMarker`) like browser verify.
 * Workflows and batches have their own modules beside this one.
 */

import { asScalarString } from "../../../utils/unknown-record.js";
import path from "node:path";
import { noteSuppressedError, unknownErrorMessage } from "../../../utils/unknown-error.js";
import { truncate } from "../../../utils/text-utils.js";
import { resolveBrowserPaneCall, resolveTabRef } from "../../browser-pane/browser-pane-call.js";
import { stringArg } from "../../browser-pane/browser-pane-arg-values.js";
import { ignoredArgumentNotes } from "../../browser-pane/browser-pane-argument-use.js";
import type { BrowserPaneCall } from "../../browser-pane/browser-pane-call.js";
import type { BrowserPaneHost } from "../../browser-pane/browser-pane-host.js";
import type { BrowserPaneNavigateOptions } from "../../browser-pane/browser-pane-navigation.js";
import { NO_PAGE_ERROR } from "../../browser-pane/browser-pane-tabs.js";
import { normalizeBrowserPaneUrl } from "../../browser-pane/browser-pane-url.js";
import { isPrivateNavigationApproved } from "../../approval/private-navigation.js";
import { BROWSER_PANE_READ_DEFAULT } from "../../browser-pane/browser-pane-diagnostics.js";
import { describeBrowserPanePrompt } from "../../browser-pane/browser-pane-prompts.js";
import { saveToolScreenshot } from "../../browser-verify/verify-screenshots.js";
import { appendToolVisionMarker } from "../../tool-result-vision.js";
import { BROWSER_PANE_ACTIONS, type BrowserPaneToolAction } from "../browser-pane-tools.js";
import { runBrowserBatch } from "./browser-pane-batch-handler.js";
import {
  answerWithoutPage,
  closedDetail,
  connectFailure,
  lacksPage,
  openElsewhere,
  withConnection
} from "./browser-pane-connection-answer.js";
import { runHandoffAction } from "./browser-pane-handoff-handlers.js";
import { runInteractionAction } from "./browser-pane-interaction-handlers.js";
import {
  failure,
  respond,
  splitResponse,
  stopped,
  tabList,
  untilStopped,
  withUserChangedPage,
  type BrowserPaneToolDeps
} from "./browser-pane-handler-shared.js";
import { gateOnUser, pageWaitsMessage } from "../../browser-pane/browser-pane-agent-guard.js";
import { toolCallAborted } from "../../../utils/tool-call-context.js";
import { captureWorkflowStep, runWorkflowAction } from "./browser-pane-workflow-handlers.js";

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

async function tabAction(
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

/** Workspace-relative when the file is inside the workspace, else absolute. */
function reportedPath(workspaceRoot: string, file: string): string {
  const relative = path.relative(workspaceRoot, file);
  return relative.startsWith("..") || path.isAbsolute(relative) ? file : relative;
}

/** The chat's durable copy of a screenshot; the pruned original when none can be kept. */
async function keptScreenshot(
  deps: BrowserPaneToolDeps,
  sessionId: string,
  file: string
): Promise<string> {
  if (!deps.keepToolImage) return file;
  try {
    return await deps.keepToolImage(sessionId, file);
  } catch (error) {
    noteSuppressedError("browser-pane-tool.keep-screenshot", error, "best-effort");
    return file;
  }
}

/**
 * The screenshot lands in the workspace's bounded screenshot directory; a chat
 * keeps a durable copy and reports that path, so the model can show it in its
 * answer after the folder is pruned. A model that can see images also gets it
 * attached.
 */
async function screenshotResult(
  call: Extract<BrowserPaneCall, { action: "screenshot" }>,
  host: BrowserPaneHost,
  deps: BrowserPaneToolDeps
): Promise<string> {
  const { workspaceRoot } = deps;
  if (call.problem) return failure(call.action, call.problem);
  if (!workspaceRoot)
    return failure("screenshot", "The screenshot has no workspace to be saved in.");
  const { region, scale } = call;
  const shot =
    region || scale !== undefined
      ? await host.screenshot({
          ...(region ? { region } : {}),
          ...(scale !== undefined ? { scale } : {})
        })
      : await host.screenshot();
  const covered = shot.region ?? region;
  const state = host.state();
  const saved = await saveToolScreenshot(workspaceRoot, Buffer.from(shot.base64, "base64"));
  const sessionId = deps.sessionId?.trim();
  const file = sessionId ? await keptScreenshot(deps, sessionId, saved) : saved;
  const json = JSON.stringify({
    success: true,
    action: "screenshot",
    url: state?.url ?? "",
    title: state?.title ?? "",
    width: shot.width,
    height: shot.height,
    ...(covered
      ? {
          region: covered,
          css_px_per_image_px: Math.round((covered.width / shot.width) * 1000) / 1000
        }
      : {}),
    screenshot_path: reportedPath(workspaceRoot, file)
  });
  if (deps.visionAvailable === false || !sessionId || !deps.attachImageFromPath) return json;
  try {
    const attachment = await deps.attachImageFromPath(sessionId, file);
    const note = `\n[Browser screenshot attached for vision: ${attachment.width}x${attachment.height} — inspect it on the next turn.]`;
    return appendToolVisionMarker(`${json}${note}`, [attachment]);
  } catch (error) {
    return `${json}\n[Screenshot vision attach failed: ${unknownErrorMessage(error)}]`;
  }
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
async function runPageReadAction(
  call: Extract<BrowserPaneCall, { action: "snapshot" | "read_text" }>,
  host: BrowserPaneHost
): Promise<string> {
  const { action } = call;
  if (call.action === "read_text") {
    const read = await host.readText(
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
  const snap = await host.snapshot({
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
async function runLogAction(
  call: Extract<BrowserPaneCall, { action: "console" | "network" }>,
  host: BrowserPaneHost
): Promise<string> {
  const { action } = call;
  if (!host.developerMode()) return failure(action, DEVELOPER_MODE_OFF);
  const log = action === "console" ? await host.consoleLog() : await host.networkLog();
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
async function runEvaluateAction(
  call: Extract<BrowserPaneCall, { action: "evaluate" }>,
  host: BrowserPaneHost
): Promise<string> {
  const { action } = call;
  if (!host.developerMode()) return failure(action, DEVELOPER_MODE_OFF);
  if (call.expression === undefined) return failure(action, "evaluate needs an expression.");
  const result = await host.evaluate(call.expression);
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
async function runNavigationAction(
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

/** Keyboard, pointer-scroll and wait actions. */
async function runInputAction(
  call: Extract<BrowserPaneCall, { action: "type" | "press" | "scroll" | "wait" }>,
  host: BrowserPaneHost
): Promise<string> {
  const { action } = call;
  switch (call.action) {
    case "type": {
      if (call.value === undefined) return failure(action, "type needs value (the text to enter).");
      const { submit, clear } = call;
      return respond(
        action,
        await host.type(call.target, call.value, {
          ...(submit !== undefined ? { submit } : {}),
          ...(clear !== undefined ? { clear } : {})
        })
      );
    }
    case "press":
      if (!call.key) return failure(action, "press needs a key (e.g. Enter, Tab, Escape).");
      return respond(action, await host.press(call.key));
    case "scroll": {
      const { deltaY, target } = call;
      return respond(
        action,
        await host.scroll({
          ...(deltaY !== undefined ? { deltaY } : {}),
          ...(target ? { target } : {})
        })
      );
    }
    case "wait": {
      const { text, ms } = call;
      return respond(
        action,
        await host.waitFor({ ...(text ? { text } : {}), ...(ms !== undefined ? { ms } : {}) })
      );
    }
  }
}

async function runAction(
  call: BrowserPaneCall,
  host: BrowserPaneHost,
  deps: BrowserPaneToolDeps
): Promise<string> {
  const { action } = call;
  switch (call.action) {
    case "navigate":
    case "back":
    case "forward":
    case "reload":
    case "tabs":
    case "new_tab":
    case "close":
      return runNavigationAction(call, host, deps);
    case "snapshot":
    case "read_text":
      return runPageReadAction(call, host);
    case "click": {
      if (call.problem) return failure(action, call.problem);
      if (!call.target)
        return failure(action, "click needs a target: ref, role+name, text, selector, or x+y.");
      return respond(
        action,
        call.options ? await host.click(call.target, call.options) : await host.click(call.target)
      );
    }
    case "hover":
    case "drag":
    case "set_value":
    case "find":
    case "viewport":
      return runInteractionAction(call, host);
    case "batch":
      return runBrowserBatch(call.steps, host, (step) => runGuardedCall(step, host, deps));
    case "type":
    case "press":
    case "scroll":
    case "wait":
      return runInputAction(call, host);
    case "console":
    case "network":
      return runLogAction(call, host);
    case "evaluate":
      return runEvaluateAction(call, host);
    case "record_start":
    case "record_stop":
    case "list_workflows":
    case "run_workflow":
      return runWorkflowAction(call, host, deps, (step) => replayStep(step, host, deps));
    case "screenshot":
      return screenshotResult(call, host, deps);
    case "dialog":
    case "upload":
    case "downloads":
    case "pdf":
      return runHandoffAction(call, host, deps);
    case "switch_tab":
    case "close_tab":
      return tabAction(call, host);
  }
}

/**
 * One call run to its JSON answer; an action that throws is answered as a
 * failure. A call waits first while the user drives the page; one that needs a
 * page where none is open says what there is instead.
 */
async function runCall(
  call: BrowserPaneCall,
  host: BrowserPaneHost,
  deps: BrowserPaneToolDeps
): Promise<string> {
  try {
    if (lacksPage(call, host)) return await answerWithoutPage(call, host, deps);
    const gate = await gateOnUser(host.drive);
    if (!gate.go) return failure(call.action, gate.message);
    const answer = await runAction(call, host, deps);
    return gate.note ? withUserChangedPage(answer, gate.note) : answer;
  } catch (error) {
    return failure(call.action, unknownErrorMessage(error));
  }
}

/** The answer to a call that a page dialog holds up; the user answers the dialog in the pane. */
function dialogRefusal(call: BrowserPaneCall, host: BrowserPaneHost): string | undefined {
  const blocking = host.blockingPrompt();
  if (!blocking || PROMPT_SAFE_ACTIONS.has(call.action)) return undefined;
  // The dialog's text is the page's: the answer carries the pane's address so provenance sees whose.
  return JSON.stringify({
    success: false,
    action: call.action,
    url: host.state()?.url ?? "",
    error: pageWaitsMessage(blocking)
  });
}

/** A stored step of a replay: held up by a dialog like the model's own calls, never recorded. */
async function replayStep(
  step: BrowserPaneCall,
  host: BrowserPaneHost,
  deps: BrowserPaneToolDeps
): Promise<string> {
  return dialogRefusal(step, host) ?? runCall(step, host, deps);
}

/**
 * {@link runCall} for a call of the model's own: refused while a page dialog
 * stops the page's scripts (the user answers it in the pane), and recorded
 * when it succeeds under a running recording.
 */
async function runGuardedCall(
  call: BrowserPaneCall,
  host: BrowserPaneHost,
  deps: BrowserPaneToolDeps
): Promise<string> {
  if (toolCallAborted()) return stopped(call.action);
  const refusal = dialogRefusal(call, host);
  if (refusal) return refusal;
  const { connection } = host.engine;
  connection?.noteCall();
  const connectsBefore = connection?.connects ?? 0;
  const response = await untilStopped(call.action, runCall(call, host, deps));
  captureWorkflowStep(host, call, response);
  return withConnection(response, call, host, connectsBefore);
}

/** The hosts a `browser` call may run on: the pane, and the user's own browser when this session offers it. */
export interface BrowserPaneHosts {
  pane?: BrowserPaneHost | undefined;
  /** The host of `engine: "chrome"`, or the reason this session cannot have one. */
  chrome?: (() => BrowserPaneHost | string) | undefined;
  /** That host only when the chat already made it. */
  openedChrome?: (() => BrowserPaneHost | undefined) | undefined;
}

/** The host `args.engine` names, or the failure answer when this session cannot offer it. */
export function pickBrowserPaneHost(
  args: Record<string, unknown>,
  hosts: BrowserPaneHosts
): { host: BrowserPaneHost | undefined; other: BrowserPaneHost | undefined } | { answer: string } {
  if (stringArg(args.engine) !== "chrome") {
    return { host: hosts.pane, other: hosts.openedChrome?.() };
  }
  const chrome = hosts.chrome?.();
  if (chrome === undefined || typeof chrome === "string") {
    return {
      answer: failure(
        stringArg(args.action) ?? "browser",
        chrome ?? "The user's own browser is not available in this session."
      )
    };
  }
  return { host: chrome, other: hosts.pane };
}

/** Dispatch the `browser` tool. Returns undefined when `name` is not handled here. */
export async function handleBrowserPaneTool(
  name: string,
  args: Record<string, unknown>,
  host: BrowserPaneHost | undefined,
  deps: BrowserPaneToolDeps = {}
): Promise<string | undefined> {
  if (name !== "browser") return undefined;
  if (!host)
    return failure(
      stringArg(args.action) ?? "browser",
      "The browser is not available in this session."
    );
  const call = resolveBrowserPaneCall(args);
  if (!call) {
    return failure(
      stringArg(args.action) ?? "browser",
      `Unknown action. Use one of: ${BROWSER_PANE_ACTIONS.join(", ")}.`
    );
  }
  const answer = withWaitingPrompt(await runGuardedCall(call, host, deps), host);
  return withIgnoredArguments(answer, ignoredArgumentNotes(args));
}

/** Names the arguments the action did not read in the answer's JSON head. */
function withIgnoredArguments(result: string, notes: readonly string[]): string {
  if (notes.length === 0) return result;
  const { json, tail } = splitResponse(result);
  return json ? `${JSON.stringify({ ...json, ignoredArguments: notes })}${tail}` : result;
}

/** Actions that never touch the page's scripts, and the answer to the dialog that holds them. */
const PROMPT_SAFE_ACTIONS = new Set<BrowserPaneToolAction>([
  "tabs",
  "close",
  "switch_tab",
  "console",
  "network",
  "dialog",
  "downloads"
]);

/** A prompt the user answers in the pane (dropdown, passkey, file chooser) is named in the result. */
function withWaitingPrompt(result: string, host: BrowserPaneHost): string {
  const prompt = host.state()?.prompt;
  if (!prompt) return result;
  try {
    const parsed: unknown = JSON.parse(result);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return result;
    return JSON.stringify({ ...parsed, waitingOnUser: describeBrowserPanePrompt(prompt) });
  } catch (error) {
    noteSuppressedError("browser-pane-tool.waiting-prompt", error, "probe");
    return result;
  }
}
