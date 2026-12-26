/**
 * The approval dialog's description of a `browser` call: the action with its
 * exact inputs, resolved exactly as the handler resolves them, and — for an
 * action on the open page — which page, from the pane and not from the model.
 * A batch lists its steps, each described as it would be on its own.
 */

import { coerceJsonObject } from "../../../utils/tool-arg-utils.js";
import {
  BROWSER_BATCH_MAX_STEPS,
  resolveBatchStepCalls
} from "../../../tools/browser-pane/browser-pane-batch.js";
import {
  resolveBrowserPaneCall,
  resolveTabRef,
  type BrowserPaneCall
} from "../../../tools/browser-pane/browser-pane-call.js";
import { isChromeEngineCall } from "../../../tools/browser-pane/browser-pane-permission.js";
import { BROWSER_WORKFLOW_MAX_STEPS } from "../../../tools/browser-pane/browser-pane-workflows.js";
import {
  validatedTargetApprovalPhrase,
  validateBrowserPaneTarget
} from "../../../tools/browser-pane/browser-pane-targets.js";
import type { BrowserPanePrompt } from "../../../tools/browser-pane/browser-pane-prompts.js";
import type {
  BrowserPaneEmulation,
  BrowserPaneTab,
  BrowserPaneTarget
} from "../../../tools/browser-pane/browser-pane-types.js";
import { toApprovalLine } from "../../../tools/definitions/tool-call-purpose.js";
import type { DisplayPhrase } from "../../../contracts/presentation-types.js";
import {
  joinedPhrase,
  phrase,
  renderBasePhrase,
  textPhrase
} from "../../../display-catalog/render-phrase.js";

/** The live page an approval is asked on (`BrowserPaneHost.state()`); absent before the first page. */
export interface BrowserApprovalPage {
  url: string;
  tabs: readonly BrowserPaneTab[];
  /** The page dialog that holds the page: its message is the page's text, quoted in the ask. */
  dialog?: { message: string };
}

/** The pane state's part an approval needs; the dialog is the active tab's open prompt when it is one. */
export function browserApprovalPageOf(state: {
  url: string;
  tabs: readonly BrowserPaneTab[];
  prompt?: BrowserPanePrompt;
}): BrowserApprovalPage {
  const { prompt } = state;
  return {
    url: state.url,
    tabs: state.tabs,
    ...(prompt?.kind === "dialog" ? { dialog: { message: prompt.message } } : {})
  };
}

// Characters of a URL, typed text and page code the approval shows, and how many options of a list.
// @provenance design
const APPROVAL_URL_CHARS = 300;
// @provenance design
const APPROVAL_TYPED_CHARS = 160;
// @provenance design
const APPROVAL_CODE_CHARS = 200;
// @provenance design
const APPROVAL_OPTIONS_SHOWN = 8;

/** Host + path of the page acted on; no query or fragment (they may carry tokens). */
function pageLocation(url: string): string {
  const parsed = URL.canParse(url) ? new URL(url) : undefined;
  if (parsed && (parsed.protocol === "http:" || parsed.protocol === "https:")) {
    const path = parsed.pathname === "/" ? "" : parsed.pathname;
    return toApprovalLine(`${parsed.host}${path}`, 80);
  }
  return toApprovalLine(url, 80);
}

function approvalTarget(target: BrowserPaneTarget | undefined): DisplayPhrase | undefined {
  const validated = validateBrowserPaneTarget(target);
  return validated.ok ? validatedTargetApprovalPhrase(validated) : undefined;
}

function tabLabel(tab: BrowserPaneTab): DisplayPhrase {
  const location = pageLocation(tab.url);
  return tab.title.trim()
    ? phrase("ask.browser.tab_titled", { title: toApprovalLine(tab.title, 60), location })
    : phrase("ask.browser.tab_untitled", { location });
}

function scrollPhrase(call: {
  target: BrowserPaneTarget | undefined;
  deltaY: number | undefined;
}): DisplayPhrase {
  const target = call.target ? approvalTarget(call.target) : undefined;
  if (call.deltaY === undefined) {
    return target
      ? phrase("ask.browser.scroll_to", { target })
      : phrase("ask.browser.scroll_screen");
  }
  const px = Math.abs(Math.round(call.deltaY));
  const up = call.deltaY < 0;
  if (!target) return phrase(up ? "ask.browser.scroll_up" : "ask.browser.scroll_down", { px });
  return phrase(up ? "ask.browser.scroll_up_at" : "ask.browser.scroll_down_at", { px, target });
}

const UNUSABLE_TARGET = (): DisplayPhrase => phrase("ask.browser.unusable_target");

/** A click with the button, count and held keys it will use. */
function clickPhrase(call: Extract<BrowserPaneCall, { action: "click" }>): DisplayPhrase {
  const target = approvalTarget(call.target);
  if (!target) return phrase("ask.browser.click_no_target");
  const { button, count, modifiers } = call.options ?? {};
  const kind =
    button === "right"
      ? "ask.browser.click_right"
      : button === "middle"
        ? "ask.browser.click_middle"
        : count === 2
          ? "ask.browser.click_double"
          : count === 3
            ? "ask.browser.click_triple"
            : "ask.browser.click";
  let action = phrase(kind, { target });
  if (button !== undefined && count !== undefined) {
    action = phrase("ask.browser.click_times", { action, count });
  }
  return modifiers?.length
    ? phrase("ask.browser.click_holding", { action, keys: modifiers.join("+") })
    : action;
}

function typePhrase(call: Extract<BrowserPaneCall, { action: "type" }>): DisplayPhrase {
  if (call.value === undefined) return phrase("ask.browser.type_no_text");
  const into = call.target
    ? (approvalTarget(call.target) ?? UNUSABLE_TARGET())
    : phrase("ask.browser.focused_field");
  let typed = phrase("ask.browser.type_into", {
    text: toApprovalLine(call.value, APPROVAL_TYPED_CHARS),
    target: into
  });
  if (call.clear) typed = phrase("ask.browser.replacing", { action: typed });
  if (call.submit) typed = phrase("ask.browser.then_enter", { action: typed });
  return typed;
}

function setValuePhrase(call: Extract<BrowserPaneCall, { action: "set_value" }>): DisplayPhrase {
  const target = approvalTarget(call.target);
  const { value } = call;
  if (!target || value === undefined) return phrase("ask.browser.set_value_none");
  if (typeof value === "boolean") {
    return phrase(value ? "ask.browser.set_on" : "ask.browser.set_off", { target });
  }
  if (typeof value === "string") {
    return phrase("ask.browser.set_value", {
      target,
      text: toApprovalLine(value, APPROVAL_TYPED_CHARS)
    });
  }
  const shown = value
    .slice(0, APPROVAL_OPTIONS_SHOWN)
    .map((option) => textPhrase(toApprovalLine(option, 60)));
  const options =
    shown.length > 0
      ? joinedPhrase("ask.layout.list", shown as [DisplayPhrase, ...DisplayPhrase[]])
      : textPhrase("");
  return phrase("ask.browser.select_options", { target, options });
}

function dialogPhrase(
  call: Extract<BrowserPaneCall, { action: "dialog" }>,
  page: BrowserApprovalPage | undefined
): DisplayPhrase {
  if (call.accept === undefined) return phrase("ask.browser.dialog_no_answer");
  if (!page?.dialog) return phrase("ask.browser.dialog_none");
  const message = toApprovalLine(page.dialog.message, APPROVAL_TYPED_CHARS);
  if (!call.accept) return phrase("ask.browser.dialog_dismiss", { message });
  return call.text === undefined
    ? phrase("ask.browser.dialog_accept", { message })
    : phrase("ask.browser.dialog_accept_text", {
        message,
        text: toApprovalLine(call.text, APPROVAL_TYPED_CHARS)
      });
}

function uploadPhrase(call: Extract<BrowserPaneCall, { action: "upload" }>): DisplayPhrase {
  if (!call.files?.length) return phrase("ask.browser.upload_no_files");
  const shown = call.files
    .slice(0, APPROVAL_OPTIONS_SHOWN)
    .map((file) => textPhrase(toApprovalLine(file, APPROVAL_URL_CHARS)));
  const files = joinedPhrase("ask.layout.list", shown as [DisplayPhrase, ...DisplayPhrase[]]);
  const target = call.target ? approvalTarget(call.target) : undefined;
  return target
    ? phrase("ask.browser.upload_into", { files, target })
    : phrase("ask.browser.upload", { files });
}

function viewportPhrase(emulation: BrowserPaneEmulation | undefined): DisplayPhrase {
  if (!emulation) return phrase("ask.browser.viewport_none");
  const parts = [
    emulation.preset,
    emulation.width !== undefined ? `${emulation.width}x${emulation.height}` : undefined,
    emulation.colorScheme
  ].filter((part): part is string => part !== undefined);
  return phrase("ask.browser.viewport", { details: parts.join(", ") });
}

function tabPhrase(
  call: Extract<BrowserPaneCall, { action: "switch_tab" | "close_tab" }>,
  page: BrowserApprovalPage | undefined
): DisplayPhrase {
  const close = call.action === "close_tab";
  const tab = page ? resolveTabRef(page.tabs, call.tabRef) : undefined;
  if (tab) {
    return phrase(close ? "ask.browser.close_tab" : "ask.browser.switch_tab", {
      tab: tabLabel(tab)
    });
  }
  return call.tabRef === undefined
    ? phrase(close ? "ask.browser.close_tab_none" : "ask.browser.switch_tab_none")
    : phrase(close ? "ask.browser.close_tab_missing" : "ask.browser.switch_tab_missing", {
        ref: toApprovalLine(String(call.tabRef), 60)
      });
}

function stepLines(
  steps: readonly unknown[],
  limit: number,
  page: BrowserApprovalPage | undefined
): DisplayPhrase {
  const lines = steps.slice(0, limit).map((raw, index) =>
    phrase("ask.browser.batch_step", {
      n: index + 1,
      action: approvalAction(coerceJsonObject(raw) ?? {}, page)
    })
  );
  return joinedPhrase("ask.layout.lines", lines as [DisplayPhrase, ...DisplayPhrase[]]);
}

function batchPhrase(
  call: Extract<BrowserPaneCall, { action: "batch" }>,
  page: BrowserApprovalPage | undefined
): DisplayPhrase {
  const steps = call.steps ?? [];
  if (steps.length === 0) return phrase("ask.browser.batch_none");
  return phrase("ask.browser.batch", {
    count: steps.length,
    steps: stepLines(steps, BROWSER_BATCH_MAX_STEPS, page)
  });
}

/** A workflow whose stored steps the plane loaded (`withWorkflowSteps`) lists every one, so every host and typed text is named. */
function workflowPhrase(
  call: Extract<BrowserPaneCall, { workflow: string | undefined }>,
  steps: readonly unknown[],
  page: BrowserApprovalPage | undefined
): DisplayPhrase {
  if (!call.workflow || steps.length === 0) return namedPhrase(call);
  return phrase("ask.browser.run_workflow_steps", {
    workflow: toApprovalLine(call.workflow, 60),
    count: steps.length,
    steps: stepLines(steps, BROWSER_WORKFLOW_MAX_STEPS, page)
  });
}

function openPhrase(
  call: Extract<BrowserPaneCall, { action: "navigate" | "new_tab" }>
): DisplayPhrase {
  const url = call.url ? toApprovalLine(call.url, APPROVAL_URL_CHARS) : undefined;
  if (call.action === "navigate") {
    return url ? phrase("ask.browser.open", { url }) : phrase("ask.browser.open_no_url");
  }
  return url ? phrase("ask.browser.open_new_tab", { url }) : phrase("ask.browser.new_empty_tab");
}

/** The calls whose description is a fixed sentence. */
const PLAIN_PHRASES: Partial<Record<BrowserPaneCall["action"], Parameters<typeof phrase>[0]>> = {
  back: "ask.browser.back",
  forward: "ask.browser.forward",
  reload: "ask.browser.reload",
  close: "ask.browser.close",
  snapshot: "ask.browser.read_page",
  read_text: "ask.browser.read_page",
  console: "ask.browser.console",
  network: "ask.browser.network",
  record_stop: "ask.browser.record_stop",
  list_workflows: "ask.browser.list_workflows",
  screenshot: "ask.browser.screenshot",
  find: "ask.browser.find",
  tabs: "ask.browser.tabs",
  downloads: "ask.browser.downloads",
  pdf: "ask.browser.pdf"
};

function namedPhrase(
  call: Extract<BrowserPaneCall, { workflow: string | undefined }>
): DisplayPhrase {
  const start = call.action === "record_start";
  return call.workflow
    ? phrase(start ? "ask.browser.record_start" : "ask.browser.run_workflow", {
        workflow: toApprovalLine(call.workflow, 60)
      })
    : phrase(start ? "ask.browser.record_start_no_name" : "ask.browser.run_workflow_no_name");
}

/** First line of the approval description: the action and its exact inputs. */
function approvalAction(
  args: Record<string, unknown>,
  page: BrowserApprovalPage | undefined
): DisplayPhrase {
  const call = resolveBrowserPaneCall(args);
  if (!call) {
    const raw = typeof args.action === "string" ? toApprovalLine(args.action, 40) : "";
    return raw
      ? phrase("ask.browser.unknown_action", { action: raw })
      : phrase("ask.browser.no_action");
  }
  const plain = PLAIN_PHRASES[call.action];
  if (plain) return phrase(plain);
  switch (call.action) {
    case "navigate":
    case "new_tab":
      return openPhrase(call);
    case "click":
      return clickPhrase(call);
    case "hover": {
      const target = approvalTarget(call.target);
      return target
        ? phrase("ask.browser.hover", { target })
        : phrase("ask.browser.hover_no_target");
    }
    case "drag": {
      const from = approvalTarget(call.target);
      const to = approvalTarget(call.to);
      return from && to
        ? phrase("ask.browser.drag", { from, to })
        : phrase("ask.browser.drag_no_target");
    }
    case "type":
      return typePhrase(call);
    case "set_value":
      return setValuePhrase(call);
    case "press":
      return call.key
        ? phrase("ask.browser.press", { key: toApprovalLine(call.key, 40) })
        : phrase("ask.browser.press_no_key");
    case "scroll":
      return scrollPhrase(call);
    case "viewport":
      return viewportPhrase(call.emulation);
    case "switch_tab":
    case "close_tab":
      return tabPhrase(call, page);
    case "wait":
      return call.text
        ? phrase("ask.browser.wait_for", { text: toApprovalLine(call.text, 60) })
        : phrase("ask.browser.wait_page");
    case "dialog":
      return dialogPhrase(call, page);
    case "upload":
      return uploadPhrase(call);
    case "evaluate":
      return call.expression !== undefined
        ? phrase("ask.browser.evaluate", {
            code: toApprovalLine(call.expression, APPROVAL_CODE_CHARS)
          })
        : phrase("ask.browser.evaluate_no_code");
    case "run_workflow":
      return workflowPhrase(call, Array.isArray(args.steps) ? args.steps : [], page);
    case "record_start":
      return namedPhrase(call);
    case "batch":
      return batchPhrase(call, page);
    default:
      return phrase("ask.browser.no_action");
  }
}

/** Actions whose subject is the page already open (not a URL in the call). */
const ACTS_ON_OPEN_PAGE: ReadonlySet<string> = new Set([
  "click",
  "hover",
  "drag",
  "type",
  "set_value",
  "press",
  "scroll",
  "find",
  "viewport",
  "back",
  "forward",
  "reload",
  "wait",
  "snapshot",
  "read_text",
  "console",
  "network",
  "evaluate",
  "run_workflow",
  "screenshot",
  "dialog",
  "upload",
  "pdf"
]);

/** A batch acts on the open page unless its first step opens another one. */
function actsOnOpenPage(call: BrowserPaneCall): boolean {
  if (call.action !== "batch") return ACTS_ON_OPEN_PAGE.has(call.action);
  const first = resolveBatchStepCalls(call.steps ?? [])[0];
  return first !== undefined && ACTS_ON_OPEN_PAGE.has(first.action);
}

/**
 * What a `browser` call will do, for the approval dialog: the action with its
 * exact inputs and, for an action on the open page, which page.
 */
export function browserApprovalPhrase(
  args: Record<string, unknown>,
  page?: BrowserApprovalPage
): DisplayPhrase {
  const step = approvalStep(args, page);
  return isChromeEngineCall(args) ? phrase("label.in_your_browser", { action: step }) : step;
}

function approvalStep(args: Record<string, unknown>, page?: BrowserApprovalPage): DisplayPhrase {
  const action = approvalAction(args, page);
  const call = resolveBrowserPaneCall(args);
  if (!call || !actsOnOpenPage(call)) return action;
  return page?.url
    ? phrase("ask.browser.on_page", { action, location: pageLocation(page.url) })
    : phrase("ask.browser.no_page", { action });
}

/** {@link browserApprovalPhrase} in the base language. */
export function describeBrowserCallForApproval(
  args: Record<string, unknown>,
  page?: BrowserApprovalPage
): string {
  return renderBasePhrase(browserApprovalPhrase(args, page));
}
