/**
 * What a `browser` tool call means, resolved once from its raw arguments.
 * The handler executes this plan and the approval dialog describes it, so the
 * user approves exactly what runs. Arguments are coerced (local models
 * stringify numbers, booleans and objects). The schema groups keys into
 * `target` / `to` / `options` objects; those, and a stringified `args`, are
 * flattened onto the root, so the older flat spelling (`selector`, `role`,
 * `submit`, `depth`…) resolves to the same call.
 */

import { coerceJsonObject, coerceOptionalBoolean } from "../../utils/tool-arg-utils.js";
import {
  BROWSER_PANE_ACTIONS,
  type BrowserPaneToolAction
} from "../definitions/browser-pane-tools.js";
import {
  batchStepsFromArgs,
  clickOptionsFromArgs,
  coerceNumberArg,
  destinationFromArgs,
  emulationFromArgs,
  fieldValueFromArgs,
  filesFromArgs,
  regionFromArgs,
  scaleFromArgs,
  stringArg,
  targetFromArgs
} from "./browser-pane-arg-values.js";
import type {
  BrowserPaneClickOptions,
  BrowserPaneEmulation,
  BrowserPaneFieldValue,
  BrowserPaneRegion,
  BrowserPaneTab,
  BrowserPaneTarget
} from "./browser-pane-types.js";

export const BROWSER_PANE_ACTION_ALIASES: Record<string, BrowserPaneToolAction> = {
  open: "navigate",
  goto: "navigate",
  go: "navigate",
  visit: "navigate",
  fill: "type",
  type_text: "type",
  key: "press",
  press_key: "press",
  read: "read_text",
  text: "read_text",
  get_text: "read_text",
  console_log: "console",
  logs: "console",
  network_log: "network",
  requests: "network",
  eval: "evaluate",
  execute: "evaluate",
  start_recording: "record_start",
  stop_recording: "record_stop",
  save_workflow: "record_stop",
  replay_workflow: "run_workflow",
  run: "run_workflow",
  list_recording: "list_workflows",
  workflows: "list_workflows",
  mouse_over: "hover",
  select: "set_value",
  select_option: "set_value",
  search: "find",
  drag_and_drop: "drag",
  resize: "viewport",
  emulate: "viewport",
  go_back: "back",
  go_forward: "forward",
  refresh: "reload",
  wait_for: "wait",
  list_tabs: "tabs",
  tab_list: "tabs",
  open_tab: "new_tab",
  newtab: "new_tab",
  select_tab: "switch_tab",
  activate_tab: "switch_tab",
  focus_tab: "switch_tab",
  tab: "switch_tab"
};

/** A browser call after argument resolution; a missing required input stays undefined. */
export type BrowserPaneCall =
  | { action: "navigate"; url: string | undefined }
  | {
      action: "click";
      target: BrowserPaneTarget | undefined;
      options: BrowserPaneClickOptions | undefined;
      problem: string | undefined;
    }
  | { action: "hover"; target: BrowserPaneTarget | undefined }
  | { action: "drag"; target: BrowserPaneTarget | undefined; to: BrowserPaneTarget | undefined }
  | {
      action: "set_value";
      target: BrowserPaneTarget | undefined;
      value: BrowserPaneFieldValue | undefined;
    }
  | { action: "find"; target: BrowserPaneTarget | undefined; max: number | undefined }
  | {
      action: "viewport";
      emulation: BrowserPaneEmulation | undefined;
      problem: string | undefined;
    }
  | {
      action: "screenshot";
      region: BrowserPaneRegion | undefined;
      scale: number | undefined;
      problem: string | undefined;
    }
  | { action: "batch"; steps: unknown[] | undefined }
  | {
      action: "type";
      value: string | undefined;
      target: BrowserPaneTarget | undefined;
      submit: boolean | undefined;
      clear: boolean | undefined;
    }
  | { action: "press"; key: string | undefined }
  | { action: "scroll"; deltaY: number | undefined; target: BrowserPaneTarget | undefined }
  | { action: "read_text"; maxChars: number | undefined }
  | { action: "console" | "network"; max: number | undefined }
  | { action: "evaluate"; expression: string | undefined }
  | { action: "record_start" | "run_workflow"; workflow: string | undefined }
  | { action: "record_stop" | "list_workflows" }
  | { action: "wait"; text: string | undefined; ms: number | undefined }
  | { action: "dialog"; accept: boolean | undefined; text: string | undefined }
  | { action: "upload"; target: BrowserPaneTarget | undefined; files: string[] | undefined }
  | { action: "new_tab"; url: string | undefined }
  | { action: "switch_tab" | "close_tab"; tabRef: string | number | undefined }
  | { action: "snapshot"; target: BrowserPaneTarget | undefined; depth: number | undefined }
  | { action: "downloads" | "pdf" }
  | { action: "tabs"; browser: string | undefined }
  | { action: "back" | "forward" | "reload" | "close" };

export function coerceBrowserPaneAction(value: unknown): BrowserPaneToolAction | undefined {
  if (typeof value !== "string") return undefined;
  const normalized = value
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
  if ((BROWSER_PANE_ACTIONS as readonly string[]).includes(normalized)) {
    return normalized as BrowserPaneToolAction;
  }
  return BROWSER_PANE_ACTION_ALIASES[normalized];
}

/** Flatten a stringified `args` and the nested `target` / `options` objects onto the root keys. */
export function normalizeBrowserPaneArgs(args: Record<string, unknown>): Record<string, unknown> {
  const nestedArgs = coerceJsonObject(args.args) ?? coerceJsonObject(args.arguments);
  const target = coerceJsonObject(args.target);
  const options = coerceJsonObject(args.options);
  return { ...(target ?? {}), ...(options ?? {}), ...(nestedArgs ?? {}), ...args };
}

/**
 * A tab by id (`tab-2`), 0-based position (`1`, `"1"`), or title / url text
 * (case-insensitive, first match). Undefined when nothing matches.
 */
export function resolveTabRef(
  tabs: readonly BrowserPaneTab[],
  ref: unknown
): BrowserPaneTab | undefined {
  if (typeof ref === "number") return Number.isInteger(ref) ? tabs[ref] : undefined;
  if (typeof ref !== "string" || !ref.trim()) return undefined;
  const wanted = ref.trim();
  const byId = tabs.find((tab) => tab.id === wanted);
  if (byId) return byId;
  if (/^\d+$/.test(wanted)) return tabs[Number(wanted)];
  const lower = wanted.toLowerCase();
  return tabs.find(
    (tab) => tab.title.toLowerCase().includes(lower) || tab.url.toLowerCase().includes(lower)
  );
}

function resolveSetValueCall(
  args: Record<string, unknown>
): Extract<BrowserPaneCall, { action: "set_value" }> {
  const explicit = fieldValueFromArgs(args.value);
  // `text` alone is the value; beside another target key it names the field.
  const value =
    explicit ??
    (targetFromArgs(args, { includeText: false }) ? undefined : fieldValueFromArgs(args.text));
  return {
    action: "set_value",
    value,
    target: targetFromArgs(args, { includeText: explicit !== undefined })
  };
}

function resolveTypeCall(
  args: Record<string, unknown>
): Extract<BrowserPaneCall, { action: "type" }> {
  const explicitValue = stringArg(args.value);
  // Without `value`, `text` is the text to type (the field is named by the other target keys).
  const value = explicitValue ?? stringArg(args.text);
  return {
    action: "type",
    value,
    target: targetFromArgs(args, { includeText: explicitValue !== undefined }),
    submit: coerceOptionalBoolean(args.submit),
    clear: coerceOptionalBoolean(args.clear)
  };
}

/** `wait`: a purely numeric `value` is a pause in milliseconds; `text` always names text to wait for. */
function resolveWaitCall(
  args: Record<string, unknown>
): Extract<BrowserPaneCall, { action: "wait" }> {
  const text = stringArg(args.text);
  const value = stringArg(args.value);
  const ms = coerceNumberArg(args.ms ?? args.timeout_ms);
  if (!text && value && ms === undefined && /^\d+(\.\d+)?$/.test(value.trim())) {
    return { action: "wait", text: undefined, ms: Number(value.trim()) };
  }
  return { action: "wait", text: text ?? value, ms };
}

/** `dialog`'s `value`: exactly `accept` or `dismiss`; anything else is not an answer. */
function dialogAnswer(value: unknown): boolean | undefined {
  const word = stringArg(value)?.trim().toLowerCase();
  return word === "accept" ? true : word === "dismiss" ? false : undefined;
}

function resolveClickCall(
  args: Record<string, unknown>
): Extract<BrowserPaneCall, { action: "click" }> {
  const options = clickOptionsFromArgs(args);
  return {
    action: "click",
    target: targetFromArgs(args, { includeText: true }),
    options: options.value,
    problem: options.problem
  };
}

function resolveDragCall(
  args: Record<string, unknown>
): Extract<BrowserPaneCall, { action: "drag" }> {
  return {
    action: "drag",
    target: targetFromArgs(args, { includeText: true }),
    to: destinationFromArgs(args.to)
  };
}

function resolveFindCall(
  args: Record<string, unknown>
): Extract<BrowserPaneCall, { action: "find" }> {
  return {
    action: "find",
    target: targetFromArgs({ ...args, text: args.text ?? args.query }, { includeText: true }),
    max: coerceNumberArg(args.max ?? args.limit)
  };
}

function resolveViewportCall(
  args: Record<string, unknown>
): Extract<BrowserPaneCall, { action: "viewport" }> {
  const emulation = emulationFromArgs(args);
  return { action: "viewport", emulation: emulation.value, problem: emulation.problem };
}

function resolveScreenshotCall(
  args: Record<string, unknown>
): Extract<BrowserPaneCall, { action: "screenshot" }> {
  const region = regionFromArgs(args.region);
  const scale = scaleFromArgs(args.scale);
  return {
    action: "screenshot",
    region: region.value,
    scale: scale.value,
    problem: region.problem ?? scale.problem
  };
}

function resolveEvaluateCall(
  args: Record<string, unknown>
): Extract<BrowserPaneCall, { action: "evaluate" }> {
  return {
    action: "evaluate",
    expression:
      stringArg(args.expression) ??
      stringArg(args.code) ??
      stringArg(args.script) ??
      stringArg(args.value)
  };
}

/** `switch_tab` / `close_tab`: whichever key names the tab. */
function resolveTabChoiceCall(
  action: "switch_tab" | "close_tab",
  args: Record<string, unknown>
): Extract<BrowserPaneCall, { action: "switch_tab" | "close_tab" }> {
  const ref =
    args.value ??
    args.tab ??
    args.tab_id ??
    args.id ??
    args.index ??
    args.nth ??
    args.text ??
    args.name;
  return { action, tabRef: typeof ref === "number" ? ref : stringArg(ref) };
}

/** Resolve raw tool arguments; undefined when the action is unknown. */
export function resolveBrowserPaneCall(
  rawArgs: Record<string, unknown>
): BrowserPaneCall | undefined {
  const args = normalizeBrowserPaneArgs(rawArgs);
  const action = coerceBrowserPaneAction(args.action);
  switch (action) {
    case undefined:
      return undefined;
    case "navigate":
      return { action, url: stringArg(args.url) ?? stringArg(args.value) ?? stringArg(args.text) };
    case "snapshot":
      return {
        action,
        target: targetFromArgs(args, { includeText: true }),
        depth: coerceNumberArg(args.depth)
      };
    case "click":
      return resolveClickCall(args);
    case "hover":
      return { action, target: targetFromArgs(args, { includeText: true }) };
    case "drag":
      return resolveDragCall(args);
    case "set_value":
      return resolveSetValueCall(args);
    case "find":
      return resolveFindCall(args);
    case "viewport":
      return resolveViewportCall(args);
    case "screenshot":
      return resolveScreenshotCall(args);
    case "batch":
      return { action, steps: batchStepsFromArgs(args.steps) };
    case "type":
      return resolveTypeCall(args);
    case "press":
      return { action, key: stringArg(args.key) ?? stringArg(args.value) ?? stringArg(args.text) };
    case "scroll":
      return {
        action,
        deltaY: coerceNumberArg(args.delta_y ?? args.deltaY ?? args.dy),
        target: targetFromArgs(args, { includeText: true })
      };
    case "read_text":
      return { action, maxChars: coerceNumberArg(args.max_chars ?? args.maxChars) };
    case "console":
    case "network":
      return { action, max: coerceNumberArg(args.max ?? args.limit ?? args.count) };
    case "evaluate":
      return resolveEvaluateCall(args);
    case "record_start":
    case "run_workflow":
      return {
        action,
        workflow: stringArg(args.workflow) ?? stringArg(args.name) ?? stringArg(args.value)
      };
    case "record_stop":
    case "list_workflows":
      return { action };
    case "wait":
      return resolveWaitCall(args);
    case "dialog":
      return { action, accept: dialogAnswer(args.value), text: stringArg(args.text) };
    case "upload":
      return {
        action,
        target: targetFromArgs(args, { includeText: true }),
        files: filesFromArgs(args)
      };
    case "tabs":
      return { action, browser: stringArg(args.value) };
    case "new_tab":
      return { action, url: stringArg(args.url) ?? stringArg(args.value) };
    case "switch_tab":
    case "close_tab":
      return resolveTabChoiceCall(action, args);
    default:
      return { action };
  }
}
