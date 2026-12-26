/**
 * Which arguments each `browser` action reads, in one table. A call that
 * carries an argument its action never reads still runs, and the result names
 * the argument and the action it belongs to, so the model does not take
 * silence for success.
 */

import { TOOL_CALL_PURPOSE_ARGUMENT } from "../definitions/tool-call-purpose.js";
import type { BrowserPaneToolAction } from "../definitions/browser-pane-tools.js";
import { normalizeBrowserPaneArgs, coerceBrowserPaneAction } from "./browser-pane-call.js";

const TARGET_KEYS = ["ref", "selector", "role", "name", "text", "x", "y", "nth", "index"] as const;
const CLICK_KEYS = ["button", "count", "click_count", "clickCount", "modifiers"] as const;
const VIEWPORT_KEYS = [
  "viewport",
  "preset",
  "width",
  "height",
  "color_scheme",
  "colorScheme",
  "scheme"
] as const;

/** Keys every action accepts or the resolver consumes before any action reads them. */
const GENERIC_KEYS: ReadonlySet<string> = new Set([
  "action",
  TOOL_CALL_PURPOSE_ARGUMENT,
  "args",
  "arguments",
  "target",
  "engine",
  "options",
  "tabId"
]);

const ACTION_KEYS: Readonly<Record<BrowserPaneToolAction, readonly string[]>> = {
  navigate: ["url", "value", "text"],
  snapshot: [...TARGET_KEYS, "depth"],
  click: [...TARGET_KEYS, ...CLICK_KEYS],
  hover: TARGET_KEYS,
  drag: [...TARGET_KEYS, "to"],
  set_value: [...TARGET_KEYS, "value"],
  find: [...TARGET_KEYS, "query", "max", "limit"],
  viewport: VIEWPORT_KEYS,
  screenshot: ["region", "scale"],
  batch: ["steps"],
  type: [...TARGET_KEYS, "value", "submit", "clear"],
  press: ["key", "value", "text"],
  scroll: [...TARGET_KEYS, "delta_y", "deltaY", "dy"],
  read_text: ["max_chars", "maxChars"],
  console: ["max", "limit", "count"],
  network: ["max", "limit", "count"],
  evaluate: ["expression", "code", "script", "value"],
  record_start: ["workflow", "name", "value"],
  run_workflow: ["workflow", "name", "value"],
  record_stop: [],
  list_workflows: [],
  wait: ["text", "value", "ms", "timeout_ms"],
  dialog: ["value", "text"],
  upload: [...TARGET_KEYS, "files", "paths", "file", "path"],
  downloads: [],
  pdf: [],
  new_tab: ["url", "value"],
  switch_tab: ["value", "tab", "tab_id", "id", "index", "nth", "text", "name"],
  close_tab: ["value", "tab", "tab_id", "id", "index", "nth", "text", "name"],
  back: [],
  forward: [],
  reload: [],
  tabs: ["value"],
  close: []
};

/** Where an argument belongs, by the action that reads it (the first listed action that does). */
const ARGUMENT_HOME: readonly { action: BrowserPaneToolAction; keys: readonly string[] }[] = [
  { action: "batch", keys: ["steps"] },
  { action: "scroll", keys: ["delta_y", "deltaY", "dy"] },
  { action: "screenshot", keys: ["region", "scale"] },
  { action: "snapshot", keys: ["depth"] },
  { action: "evaluate", keys: ["expression", "code", "script"] },
  { action: "press", keys: ["key"] },
  { action: "viewport", keys: ["viewport", "preset", "width", "height", "color_scheme"] },
  { action: "drag", keys: ["to"] },
  { action: "click", keys: ["button", "count", "modifiers"] },
  { action: "type", keys: ["submit", "clear"] },
  { action: "navigate", keys: ["url"] },
  { action: "read_text", keys: ["max_chars", "maxChars"] },
  { action: "wait", keys: ["ms", "timeout_ms"] },
  { action: "upload", keys: ["files", "paths", "file", "path"] }
];

function present(value: unknown): boolean {
  if (value === undefined || value === null || value === "") return false;
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === "object") return Object.keys(value).length > 0;
  return true;
}

/**
 * Compact notes (`steps: ignored by wait, use action batch`) for the arguments of a raw call
 * that its action does not read; empty when nothing was dropped.
 */
export function ignoredArgumentNotes(rawArgs: Record<string, unknown>): string[] {
  const args = normalizeBrowserPaneArgs(rawArgs);
  const action = coerceBrowserPaneAction(args.action);
  if (!action) return [];
  const used = new Set(ACTION_KEYS[action]);
  const notes: string[] = [];
  for (const [key, value] of Object.entries(args)) {
    if (GENERIC_KEYS.has(key) || used.has(key) || !present(value)) continue;
    const home = ARGUMENT_HOME.find((entry) => entry.keys.includes(key))?.action;
    notes.push(
      home ? `${key}: ignored by ${action}, use action ${home}` : `${key}: ignored by ${action}`
    );
  }
  return notes;
}
