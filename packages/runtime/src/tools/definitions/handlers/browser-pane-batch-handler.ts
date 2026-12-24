/**
 * Runs a validated batch (`browser-pane-batch.ts`): the steps in order on the
 * active tab, the first failure ending the run, one compact answer — a line
 * per step, then where the page stands. The last step's data (snapshot, text,
 * matches, a screenshot with its vision attachment) rides in `output`.
 */

import { scaleToolBudget } from "../../../utils/tool-call-context.js";
import { truncate } from "../../../utils/text-utils.js";
import type { BrowserPaneCall } from "../../browser-pane/browser-pane-call.js";
import type { BrowserPaneHost } from "../../browser-pane/browser-pane-host.js";
import { planBrowserBatch } from "../../browser-pane/browser-pane-batch.js";
import { withIntentStep } from "../../browser-pane/browser-pane-intent.js";
import { failure, splitResponse } from "./browser-pane-handler-shared.js";
import type { BrowserCallRunner } from "./browser-pane-workflow-handlers.js";

/**
 * Characters of one step's line at the default window (scaled to the live one):
 * enough for a click's "what it hit and how the page looks now".
 * @provenance design
 */
const BATCH_LINE_CHARS = 240;

/** The keys every action answer carries; the rest of the last step's answer is its output. */
const ENVELOPE_KEYS: ReadonlySet<string> = new Set([
  "success",
  "action",
  "url",
  "title",
  "detail",
  "error",
  "tabChange",
  "pageErrors",
  "connection"
]);

function stepLine(index: number, call: BrowserPaneCall, json: Record<string, unknown> | undefined) {
  const ok = json?.success === true;
  // An `evaluate` before the last step has no output slot: its value is its line.
  const value = call.action === "evaluate" ? json?.result : undefined;
  const text = ok ? (json.detail ?? (typeof value === "string" ? value : undefined)) : json?.error;
  const note = typeof text === "string" && text ? `: ${text}` : ok ? "" : ": the step failed";
  const cap = scaleToolBudget(BATCH_LINE_CHARS);
  return truncate(`${index + 1} ${call.action} ${ok ? "ok" : "FAILED"}${note}`, cap);
}

function outputOf(json: Record<string, unknown> | undefined): Record<string, unknown> | undefined {
  const entries = Object.entries(json ?? {}).filter(([key]) => !ENVELOPE_KEYS.has(key));
  return entries.length > 0 ? Object.fromEntries(entries) : undefined;
}

export async function runBrowserBatch(
  rawSteps: readonly unknown[] | undefined,
  host: BrowserPaneHost,
  runStep: BrowserCallRunner
): Promise<string> {
  const plan = planBrowserBatch(rawSteps);
  if (!plan.ok) return failure("batch", plan.error);
  const lines: string[] = [];
  let output: Record<string, unknown> | undefined;
  let tail = "";
  let failedAt: number | undefined;
  const changes: Record<string, unknown> = {};
  for (const [index, call] of plan.calls.entries()) {
    const { json, tail: stepTail } = splitResponse(
      await withIntentStep({ index: index + 1, total: plan.calls.length }, () => runStep(call))
    );
    lines.push(stepLine(index, call, json));
    // The newest tab change and the first page errors of the run ride along.
    if (json?.tabChange) changes.tabChange = json.tabChange;
    if (json?.pageErrors && !changes.pageErrors) changes.pageErrors = json.pageErrors;
    if (json?.success !== true) {
      failedAt = index;
      break;
    }
    if (index === plan.calls.length - 1) {
      output = outputOf(json);
      tail = stepTail;
    }
  }
  const ran = failedAt === undefined ? plan.calls.length : failedAt;
  const state = host.state();
  const summary = JSON.stringify({
    success: failedAt === undefined && !plan.stopped,
    action: "batch",
    url: state?.url ?? "",
    title: state?.title ?? "",
    steps: plan.calls.length,
    ran,
    ...(failedAt !== undefined
      ? { failed_step: failedAt + 1, not_run: plan.calls.length - failedAt - 1 }
      : {}),
    ...(plan.stopped
      ? { stopped_before_step: plan.stopped.step, stopped_reason: plan.stopped.reason }
      : {}),
    results: lines,
    ...changes,
    ...(output ? { output } : {})
  });
  return `${summary}${tail}`;
}
