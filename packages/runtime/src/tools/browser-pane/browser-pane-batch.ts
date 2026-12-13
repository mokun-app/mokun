/**
 * The `batch` action's rules: a list of ordinary `browser` calls run in order
 * on the active tab in one tool call. The plan is validated whole before step
 * one runs, so a refusal never leaves a half-done page behind, and one
 * approval can name everything that will happen.
 *
 * - Not allowed inside a batch: `batch`, workflows (`record_start`,
 *   `record_stop`, `run_workflow`, `list_workflows`), `close`, every tab
 *   action — a batch stays on the tab it starts on — and the actions that hand
 *   data across the page's border (`dialog`, `upload`, `downloads`, `pdf`),
 *   which keep their own approval. The DevTools actions run as steps behind
 *   the same developer-mode gate; the batch's approval lists an `evaluate`
 *   step's code like any other step's input.
 * - Navigation (`navigate`) is allowed once, as the first step: one approval
 *   names one host.
 * - A step that returns its output (`snapshot`, `read_text`, `find`,
 *   `screenshot`, `console`, `network`) must be the last, so the one result
 *   carries it whole. `evaluate` may run anywhere: last, its value is the
 *   output; earlier, its value rides in its step line.
 */

import type { BrowserPaneToolAction } from "../definitions/browser-pane-tools.js";
import { coerceJsonObject } from "../definitions/handlers/tool-arg-utils.js";
import { resolveBrowserPaneCall, type BrowserPaneCall } from "./browser-pane-call.js";

/** Actions a batch refuses (see the module comment). */
const NOT_IN_BATCH: ReadonlySet<BrowserPaneToolAction> = new Set([
  "batch",
  "record_start",
  "record_stop",
  "run_workflow",
  "list_workflows",
  "close",
  "tabs",
  "new_tab",
  "switch_tab",
  "close_tab",
  "dialog",
  "upload",
  "downloads",
  "pdf"
]);

/**
 * Most steps one batch runs: past this the model is scripting, not acting, and
 * a failed step far down leaves a long tail unrun.
 * @provenance cap
 */
export const BROWSER_BATCH_MAX_STEPS = 16;

/** Actions whose answer is data the model reads (the batch result carries the last one). */
export const BATCH_OUTPUT_ACTIONS: ReadonlySet<BrowserPaneToolAction> = new Set([
  "snapshot",
  "read_text",
  "find",
  "screenshot",
  "console",
  "network"
]);

/** The steps of a batch as resolved calls; undefined for a step that is not a usable call. */
export function resolveBatchStepCalls(
  steps: readonly unknown[]
): Array<BrowserPaneCall | undefined> {
  return steps.map((step) => {
    const args = coerceJsonObject(step);
    return args ? resolveBrowserPaneCall(args) : undefined;
  });
}

export type BrowserBatchPlan =
  | {
      ok: true;
      calls: BrowserPaneCall[];
      /** Set when a rule ended the plan early: the steps after `calls` are not run. */
      stopped?: { step: number; reason: string };
    }
  | { ok: false; error: string };

function refuse(step: number, reason: string): BrowserBatchPlan {
  return { ok: false, error: `Step ${step}: ${reason} Nothing was run.` };
}

/** Resolve and check every step of a batch; the first broken rule refuses the whole batch. */
export function planBrowserBatch(steps: readonly unknown[] | undefined): BrowserBatchPlan {
  if (!steps || steps.length === 0) {
    return { ok: false, error: "batch needs steps: [{action, …}, …]." };
  }
  if (steps.length > BROWSER_BATCH_MAX_STEPS) {
    return {
      ok: false,
      error: `A batch runs at most ${BROWSER_BATCH_MAX_STEPS} steps; split it. Nothing was run.`
    };
  }
  const calls: BrowserPaneCall[] = [];
  let stopped: { step: number; reason: string } | undefined;
  for (const [index, call] of resolveBatchStepCalls(steps).entries()) {
    const step = index + 1;
    const reason = !call
      ? "is not a browser call (it needs a known action)."
      : NOT_IN_BATCH.has(call.action)
        ? `${call.action} cannot run inside a batch; call it on its own.`
        : call.action === "navigate" && index > 0
          ? "navigate can only be the first step of a batch (one approval names one host); send it as its own call."
          : undefined;
    if (reason) {
      if (calls.length === 0) return refuse(step, reason);
      stopped = { step, reason };
      break;
    }
    calls.push(call!);
    if (BATCH_OUTPUT_ACTIONS.has(call!.action) && index < steps.length - 1) {
      stopped = {
        step: step + 1,
        reason: `${call!.action} returns its output, so it ends the batch; send the remaining steps as a new call.`
      };
      break;
    }
  }
  return { ok: true, calls, ...(stopped ? { stopped } : {}) };
}

/** The actions of a batch's steps (undefined for a step that names none); empty for any other call. */
export function batchStepActions(
  rawArgs: Record<string, unknown>
): Array<BrowserPaneToolAction | undefined> {
  const call = resolveBrowserPaneCall(rawArgs);
  if (call?.action !== "batch") return [];
  return resolveBatchStepCalls(call.steps ?? []).map((step) => step?.action);
}
