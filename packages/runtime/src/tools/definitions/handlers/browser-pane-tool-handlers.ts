/**
 * `browser` tool: the agent's side of the persistent browser pane. The call
 * plan (`resolveBrowserPaneCall`, shared with the approval dialog) is mapped
 * onto `BrowserPaneHost` and answered with compact JSON. Screenshots ride the
 * tool-vision marker plane (`appendToolVisionMarker`) like browser verify.
 * Workflows and batches have their own modules beside this one.
 */

import { noteSuppressedError, unknownErrorMessage } from "../../../utils/unknown-error.js";
import { resolveBrowserPaneCall } from "../../browser-pane/browser-pane-call.js";
import { stringArg } from "../../browser-pane/browser-pane-arg-values.js";
import { ignoredArgumentNotes } from "../../browser-pane/browser-pane-argument-use.js";
import type { BrowserPaneCall } from "../../browser-pane/browser-pane-call.js";
import type { BrowserPaneHost } from "../../browser-pane/browser-pane-host.js";
import { describeBrowserPanePrompt } from "../../browser-pane/browser-pane-prompts.js";
import { BROWSER_PANE_ACTIONS, type BrowserPaneToolAction } from "../browser-pane-tools.js";
import { runBrowserBatch } from "./browser-pane-batch-handler.js";
import { answerWithoutPage, lacksPage, withConnection } from "./browser-pane-connection-answer.js";
import { runHandoffAction } from "./browser-pane-handoff-handlers.js";
import { runInteractionAction } from "./browser-pane-interaction-handlers.js";
import {
  failure,
  respond,
  splitResponse,
  stopped,
  untilStopped,
  withUserChangedPage,
  type BrowserPaneToolDeps
} from "./browser-pane-handler-shared.js";
import { gateOnUser, pageWaitsMessage } from "../../browser-pane/browser-pane-agent-guard.js";
import { toolCallAborted } from "../../../utils/tool-call-context.js";
import { captureWorkflowStep, runWorkflowAction } from "./browser-pane-workflow-handlers.js";
import { screenshotResult } from "./browser-pane-screenshot-handler.js";
import {
  tabAction,
  runPageReadAction,
  runLogAction,
  runEvaluateAction,
  runNavigationAction
} from "./browser-pane-page-handlers.js";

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
        await host.agent.type(call.target, call.value, {
          ...(submit !== undefined ? { submit } : {}),
          ...(clear !== undefined ? { clear } : {})
        })
      );
    }
    case "press":
      if (!call.key) return failure(action, "press needs a key (e.g. Enter, Tab, Escape).");
      return respond(action, await host.agent.press(call.key));
    case "scroll": {
      const { deltaY, target } = call;
      return respond(
        action,
        await host.agent.scroll({
          ...(deltaY !== undefined ? { deltaY } : {}),
          ...(target ? { target } : {})
        })
      );
    }
    case "wait": {
      const { text, ms } = call;
      return respond(
        action,
        await host.agent.waitFor({ ...(text ? { text } : {}), ...(ms !== undefined ? { ms } : {}) })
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
        call.options
          ? await host.agent.click(call.target, call.options)
          : await host.agent.click(call.target)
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
    noteSuppressedError("browser-pane-tool-handlers.waiting-prompt", error, "probe");
    return result;
  }
}
