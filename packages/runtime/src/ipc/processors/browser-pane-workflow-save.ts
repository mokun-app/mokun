/**
 * "Als Ablauf speichern": the browser calls behind a step card, read back from
 * the transcript (assistant tool calls and their results) and stored as one
 * Ablauf through `browser-pane-workflows.ts`. A step is built by the same
 * function a live recording uses (`stepArgsFromCall`), so typed text, stable
 * element names and the step format follow one rule; refs are named from the
 * snapshots the chat itself read.
 */

import type { StoreMessage } from "../../contracts/store-message.js";
import {
  resolveBrowserPaneCall,
  type BrowserPaneCall
} from "../../tools/browser-pane/browser-pane-call.js";
import { planBrowserBatch } from "../../tools/browser-pane/browser-pane-batch.js";
import {
  BROWSER_WORKFLOW_ACTIONS,
  BROWSER_WORKFLOW_MAX_STEPS,
  BROWSER_WORKFLOW_NAME_MAX_CHARS,
  BrowserWorkflowRecorder,
  loadWorkflow,
  saveWorkflow,
  type BrowserWorkflowAction,
  type BrowserWorkflowStep
} from "../../tools/browser-pane/browser-pane-workflows.js";
import {
  splitResponse,
  responseSuccess
} from "../../tools/definitions/handlers/browser-pane-handler-shared.js";
import { stepArgsFromCall } from "../../tools/definitions/handlers/browser-pane-workflow-handlers.js";
import { parseNormalizedToolArguments } from "../../agent/dialect/tool-arg-normalize.js";
import { noteSuppressedError, unknownErrorMessage } from "../../utils/unknown-error.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";

export type SaveBrowserFlowResult =
  | { success: true; workflow: string; steps: number }
  | { success: false; error: string; exists?: true };

/**
 * Most card steps one request names; a card is one stretch of a turn, far below the replay cap.
 * @provenance cap
 */
const MAX_STEP_IDS = 500;

/** Calls that only read or manage the pane: a recording does not keep them, so neither does a saved card. */
const NOT_A_PAGE_ACTION: ReadonlySet<BrowserPaneCall["action"]> = new Set([
  "snapshot",
  "find",
  "read_text",
  "console",
  "network",
  "screenshot",
  "tabs",
  "downloads",
  "list_workflows",
  "record_start",
  "record_stop"
]);

const WORKFLOW_ACTIONS: ReadonlySet<string> = new Set(BROWSER_WORKFLOW_ACTIONS);

type FlowSteps = { ok: true; steps: BrowserWorkflowStep[] } | { ok: false; error: string };

/** The tool-call ids of the card's steps, from the steps the transcript kept per turn. */
function toolCallIdsOf(
  messages: readonly StoreMessage[],
  stepIds: readonly string[]
): { ok: true; ids: Set<string> } | { ok: false; error: string } {
  const byStep = new Map<string, { toolName?: string; toolCallId?: string }>();
  for (const message of messages) {
    for (const step of message.turnPresentation?.steps ?? []) byStep.set(step.id, step);
  }
  const ids = new Set<string>();
  for (const stepId of stepIds) {
    const step = byStep.get(stepId);
    if (!step) {
      return {
        ok: false,
        error: "These steps are not in the chat yet; save once the turn is done."
      };
    }
    if (step.toolName !== "browser" || !step.toolCallId) {
      return { ok: false, error: "Only browser steps can be saved as an Ablauf." };
    }
    ids.add(step.toolCallId);
  }
  return { ok: true, ids };
}

/** What to keep of one finished call: its steps, or the reason it cannot be one. */
function stepsOfCall(
  call: BrowserPaneCall,
  response: string,
  names: BrowserWorkflowRecorder
): FlowSteps {
  const { json } = splitResponse(response);
  if (call.action === "snapshot") {
    if (typeof json?.snapshot === "string") names.noteSnapshot(json.snapshot);
    return { ok: true, steps: [] };
  }
  if (NOT_A_PAGE_ACTION.has(call.action)) return { ok: true, steps: [] };
  if (call.action === "batch") {
    const plan = planBrowserBatch(call.steps);
    if (!plan.ok) return { ok: false, error: plan.error };
    if (plan.stopped) {
      return { ok: false, error: "A batch that stopped early cannot be saved as an Ablauf." };
    }
    if (!responseSuccess(response)) {
      return { ok: false, error: "A batch that did not finish cannot be saved as an Ablauf." };
    }
    const all: BrowserWorkflowStep[] = [];
    for (const inner of plan.calls) {
      const part = stepsOfCall(inner, response, names);
      if (!part.ok) return part;
      all.push(...part.steps);
    }
    return { ok: true, steps: all };
  }
  if (!responseSuccess(response)) return { ok: true, steps: [] };
  if (!WORKFLOW_ACTIONS.has(call.action)) {
    return { ok: false, error: `The step “${call.action}” cannot be part of an Ablauf.` };
  }
  const args = stepArgsFromCall(call, names);
  if (!args) {
    return {
      ok: false,
      error: `The step “${call.action}” names its element only by a snapshot ref, so it could not be replayed.`
    };
  }
  const url = typeof json?.url === "string" && json.url ? json.url : undefined;
  return {
    ok: true,
    steps: [{ action: call.action as BrowserWorkflowAction, args, ...(url ? { url } : {}) }]
  };
}

function argsOfCalls(messages: readonly StoreMessage[]): Map<string, Record<string, unknown>> {
  const args = new Map<string, Record<string, unknown>>();
  for (const message of messages) {
    for (const call of message.toolCalls ?? []) {
      if (call.function.name === "browser") {
        args.set(call.id, parseNormalizedToolArguments(call.function.arguments));
      }
    }
  }
  return args;
}

/**
 * The Ablauf steps of the chosen calls, in transcript order. Every browser call
 * is walked (a snapshot outside the card still names refs inside it); only the
 * chosen ones contribute steps.
 */
export function browserFlowStepsFromChat(
  messages: readonly StoreMessage[],
  stepIds: readonly string[]
): FlowSteps {
  const chosen = toolCallIdsOf(messages, stepIds);
  if (!chosen.ok) return chosen;
  const argsById = argsOfCalls(messages);
  const names = new BrowserWorkflowRecorder();
  const steps: BrowserWorkflowStep[] = [];
  for (const message of messages) {
    const raw = message.role === "tool" ? argsById.get(message.toolCallId ?? "") : undefined;
    const call = raw ? resolveBrowserPaneCall(raw) : undefined;
    if (!call || !message.toolCallId) continue;
    const response = message.modelText ?? message.text;
    if (!chosen.ids.has(message.toolCallId)) {
      if (call.action === "snapshot") stepsOfCall(call, response, names);
      continue;
    }
    const part = stepsOfCall(call, response, names);
    if (!part.ok) return part;
    steps.push(...part.steps);
  }
  if (steps.length === 0)
    return { ok: false, error: "These steps contain no page action to save." };
  if (steps.length > BROWSER_WORKFLOW_MAX_STEPS) {
    return { ok: false, error: `An Ablauf holds at most ${BROWSER_WORKFLOW_MAX_STEPS} steps.` };
  }
  return { ok: true, steps };
}

function cleanStepIds(value: unknown): string[] | undefined {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_STEP_IDS) return undefined;
  return value.every((id) => typeof id === "string" && id) ? (value as string[]) : undefined;
}

/** `browserPaneSaveWorkflow`: local only; the caller has already refused a remote client. */
export async function userSaveWorkflow(
  deps: Pick<IpcServerDeps, "store" | "workspaceRoot">,
  input: Record<string, unknown>
): Promise<SaveBrowserFlowResult> {
  const name = typeof input.name === "string" ? input.name.trim() : "";
  if (!name || name.length > BROWSER_WORKFLOW_NAME_MAX_CHARS) {
    return {
      success: false,
      error: `A name is required (at most ${BROWSER_WORKFLOW_NAME_MAX_CHARS} characters).`
    };
  }
  const stepIds = cleanStepIds(input.stepIds);
  if (!stepIds) return { success: false, error: "stepIds must name the card's steps." };
  const built = browserFlowStepsFromChat(deps.store.getState().messages, stepIds);
  if (!built.ok) return { success: false, error: built.error };
  try {
    const taken = await loadWorkflow(deps.workspaceRoot, name);
    if (taken.ok !== false || taken.reason !== "missing") {
      if (input.replace !== true) {
        return { success: false, error: `An Ablauf named “${name}” already exists.`, exists: true };
      }
    }
    const saved = await saveWorkflow(deps.workspaceRoot, {
      name,
      ...(taken.ok ? { createdAt: taken.workflow.createdAt } : {}),
      steps: built.steps
    });
    return { success: true, workflow: saved.name, steps: saved.steps.length };
  } catch (error) {
    noteSuppressedError("browser-pane-workflow-save", error, "best-effort");
    return {
      success: false,
      error: `The Ablauf could not be saved (${unknownErrorMessage(error)}).`
    };
  }
}
