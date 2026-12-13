/**
 * The `browser` tool's workflow side: which resolved calls are recorded and
 * with what arguments, the four workflow actions, and the step-by-step replay.
 */

import { normalizeBrowserPaneUrl } from "../../browser-pane/browser-pane-url.js";
import { unknownErrorMessage } from "../../../utils/unknown-error.js";
import { isRecord } from "../../../utils/unknown-record.js";
import {
  resolveBrowserPaneCall,
  type BrowserPaneCall
} from "../../browser-pane/browser-pane-call.js";
import type { BrowserPaneHost } from "../../browser-pane/browser-pane-host.js";
import { withIntentStep } from "../../browser-pane/browser-pane-intent.js";
import {
  BROWSER_WORKFLOW_ACTIONS,
  listWorkflows,
  loadWorkflow,
  saveWorkflow,
  type BrowserWorkflow,
  type BrowserWorkflowRecorder,
  type BrowserWorkflowStep,
  type BrowserWorkflowAction
} from "../../browser-pane/browser-pane-workflows.js";
import type { BrowserPaneTarget } from "../../browser-pane/browser-pane-types.js";
import {
  failure,
  responseFailureDetail,
  responseSuccess,
  splitResponse,
  type BrowserPaneToolDeps
} from "./browser-pane-handler-shared.js";

/** Runs one resolved call and answers its JSON (never throws). */
export type BrowserCallRunner = (call: BrowserPaneCall) => Promise<string>;

const WORKFLOWS_UNAVAILABLE = "Workflows are not available in this session.";

const LOCATOR_KEYS = ["role", "name", "text", "selector", "x", "y"] as const;

/**
 * A ref lives only as long as its snapshot, so a recorded step never keeps one:
 * it keeps what else names the element, else the role and name the ref had in
 * the snapshot the model read. Null when nothing stable names it.
 */
function recordableTarget(
  stable: StableTargetLookup,
  target: BrowserPaneTarget | undefined
): Record<string, unknown> | null {
  if (!target) return {};
  const { ref, ...rest } = target;
  if (Object.keys(rest).length > 0 || ref === undefined) return rest;
  const named = stable.stableTargetOf(ref);
  return named ? { ...named } : null;
}

/** What names a snapshot ref again later: the live recorder, or one rebuilt from a chat's snapshots. */
export type StableTargetLookup = Pick<BrowserWorkflowRecorder, "stableTargetOf">;

/** Rebuild the tool arguments a resolved call came from, for recording (replayed via `resolveBrowserPaneCall`); null when its target has no stable name. */
export function stepArgsFromCall(
  call: BrowserPaneCall,
  stable: StableTargetLookup
): Record<string, unknown> | null {
  const target = "target" in call ? recordableTarget(stable, call.target) : {};
  if (target === null) return null;
  switch (call.action) {
    case "navigate":
    case "new_tab":
      return { url: call.url };
    case "click":
      return { ...target, ...call.options };
    case "hover":
      return target;
    case "drag": {
      const to = recordableTarget(stable, call.to);
      return to === null ? null : { ...target, to };
    }
    case "set_value":
      return { ...target, value: call.value };
    case "type":
      return {
        ...target,
        value: call.value,
        ...(call.submit !== undefined ? { submit: call.submit } : {}),
        ...(call.clear !== undefined ? { clear: call.clear } : {})
      };
    case "press":
      return { key: call.key };
    case "scroll":
      return { ...target, ...(call.deltaY !== undefined ? { delta_y: call.deltaY } : {}) };
    case "wait":
      return {
        ...(call.text ? { text: call.text } : {}),
        ...(call.ms !== undefined ? { ms: call.ms } : {})
      };
    case "switch_tab":
    case "close_tab":
      return { value: call.tabRef };
    default:
      return {};
  }
}

/** Append a successful page action to the running recording (a no-op otherwise); a snapshot is remembered for the refs after it. */
export function captureWorkflowStep(
  host: BrowserPaneHost,
  call: BrowserPaneCall,
  response: string
): void {
  if (!responseSuccess(response)) return;
  if (call.action === "snapshot") {
    const text = splitResponse(response).json?.snapshot;
    if (typeof text === "string") host.recorder.noteSnapshot(text);
    return;
  }
  if (!host.recorder.isActive()) return;
  if (!(BROWSER_WORKFLOW_ACTIONS as readonly string[]).includes(call.action)) return;
  const args = stepArgsFromCall(call, host.recorder);
  const url = host.state()?.url;
  host.recorder.add({
    action: call.action as BrowserWorkflowAction,
    args: args ?? { unstable: true },
    ...(url ? { url } : {})
  });
}

function hostnameOf(url: string | undefined): string | undefined {
  return url && URL.canParse(url) ? new URL(url).hostname.toLowerCase() : undefined;
}

/** A host the ask named, or a subdomain of one, the way a host rule covers it (`example.com` redirecting to `www.example.com`). */
function hostCovered(hosts: ReadonlySet<string>, landed: string): boolean {
  return [...hosts].some((host) => landed === host || landed.endsWith(`.${host}`));
}

/** The page the replay starts on and every page its navigations name: the hosts the ask covered. */
function approvedHosts(
  workflow: BrowserWorkflow,
  startUrl: string | undefined,
  workspaceRoot: string | undefined
): Set<string> {
  const hosts = new Set<string>();
  const start = hostnameOf(startUrl);
  if (start) hosts.add(start);
  for (const step of workflow.steps) {
    if (step.action !== "navigate" && step.action !== "new_tab") continue;
    const url = typeof step.args.url === "string" ? step.args.url : undefined;
    const normalized = url
      ? normalizeBrowserPaneUrl(url, "agent", workspaceRoot ? { workspaceRoot } : {})
      : undefined;
    const host = normalized?.ok ? hostnameOf(normalized.url) : undefined;
    if (host) hosts.add(host);
  }
  return hosts;
}

/** `args` without refs; `refOnly` when a ref was all that named an element. */
function withoutRefs(args: Record<string, unknown>): {
  args: Record<string, unknown>;
  refOnly: boolean;
} {
  let refOnly = false;
  const strip = (target: Record<string, unknown>): Record<string, unknown> => {
    if (!("ref" in target)) return target;
    const { ref: _ref, ...rest } = target;
    if (!LOCATOR_KEYS.some((key) => rest[key] !== undefined)) refOnly = true;
    return rest;
  };
  const stripped = strip(args);
  const nested = Object.fromEntries(
    (["target", "to"] as const).flatMap((key) => {
      const value = stripped[key];
      return isRecord(value) ? [[key, strip(value)] as const] : [];
    })
  );
  return { args: { ...stripped, ...nested }, refOnly };
}

/** Why a stored step may not run as written; undefined when it may. */
function refusalOf(step: BrowserWorkflowStep): string | undefined {
  if (step.args.redacted === true) {
    return "typed text is not stored in workflows; type it yourself, then run the rest";
  }
  if (step.args.unstable === true) {
    return "no stable name for this step's element was recorded; record it again after a snapshot";
  }
  return undefined;
}

/** Replay a saved workflow step by step on the live pane; a failed step stops the run. */
async function runWorkflowSteps(
  workflow: BrowserWorkflow,
  host: BrowserPaneHost,
  run: BrowserCallRunner,
  workspaceRoot: string
): Promise<string> {
  const results: Array<Record<string, unknown>> = [];
  const hosts = approvedHosts(workflow, host.state()?.url, workspaceRoot);
  let failed = false;
  const fail = (index: number, action: string, detail: string) => {
    results.push({ step: index, action, success: false, detail });
    failed = true;
  };
  for (let index = 0; index < workflow.steps.length; index += 1) {
    const step = workflow.steps[index]!;
    if (failed) {
      results.push({
        step: index,
        action: step.action,
        success: false,
        detail: "skipped after a failed step"
      });
      continue;
    }
    const refusal = refusalOf(step);
    if (refusal) {
      fail(index, step.action, refusal);
      continue;
    }
    const { args, refOnly } = withoutRefs(step.args);
    const call = refOnly ? undefined : resolveBrowserPaneCall({ ...args, action: step.action });
    if (!call) {
      fail(
        index,
        step.action,
        refOnly
          ? "the step names its element by a snapshot ref, which a replay never acts on"
          : "unrecognized step"
      );
      continue;
    }
    const response = await withIntentStep({ index: index + 1, total: workflow.steps.length }, () =>
      run(call)
    );
    const ok = responseSuccess(response);
    if (!ok) {
      fail(index, step.action, responseFailureDetail(response));
      continue;
    }
    const landed = hostnameOf(host.state()?.url);
    if (landed && !hostCovered(hosts, landed)) {
      fail(
        index,
        step.action,
        `the page moved to ${landed}, which the approved workflow never names`
      );
      continue;
    }
    results.push({ step: index, action: step.action, success: true });
  }
  return JSON.stringify({
    success: !failed,
    action: "run_workflow",
    url: host.state()?.url ?? "",
    title: host.state()?.title ?? "",
    workflow: workflow.name,
    steps: results.length,
    ran: results.filter((result) => result.success === true).length,
    results
  });
}

/** `record_start`, `record_stop`, `list_workflows` and `run_workflow`. */
export async function runWorkflowAction(
  call: Extract<
    BrowserPaneCall,
    { action: "record_start" | "record_stop" | "list_workflows" | "run_workflow" }
  >,
  host: BrowserPaneHost,
  deps: BrowserPaneToolDeps,
  run: BrowserCallRunner
): Promise<string> {
  const { action } = call;
  switch (action) {
    case "record_start": {
      if (!call.workflow) return failure(action, "record_start needs a workflow name.");
      if (host.recorder.isActive()) {
        return failure(action, "A recording is already running; stop it first.");
      }
      host.recorder.start(call.workflow);
      return JSON.stringify({
        success: true,
        action,
        workflow: call.workflow,
        detail: "Recording started. Take the steps, then record_stop to save."
      });
    }
    case "record_stop": {
      if (!deps.workspaceRoot) return failure(action, WORKFLOWS_UNAVAILABLE);
      const recorded = host.recorder.peek();
      if (!recorded) return failure(action, "No recording is running.");
      if (recorded.steps.length === 0) {
        host.recorder.stop();
        return failure(action, "Nothing was recorded (no page actions ran).");
      }
      let saved: BrowserWorkflow;
      try {
        saved = await saveWorkflow(deps.workspaceRoot, {
          name: recorded.name,
          steps: recorded.steps
        });
      } catch (error) {
        return failure(
          action,
          `The workflow could not be saved (${unknownErrorMessage(error)}); the recording is kept, so record_stop again.`
        );
      }
      host.recorder.stop();
      return JSON.stringify({
        success: true,
        action,
        workflow: saved.name,
        steps: saved.steps.length,
        detail: "Workflow saved."
      });
    }
    case "list_workflows": {
      if (!deps.workspaceRoot) return failure(action, WORKFLOWS_UNAVAILABLE);
      const workflows = await listWorkflows(deps.workspaceRoot);
      return JSON.stringify({ success: true, action, workflows });
    }
    case "run_workflow": {
      if (!call.workflow) return failure(action, "run_workflow needs a workflow name.");
      if (!deps.workspaceRoot) return failure(action, WORKFLOWS_UNAVAILABLE);
      const loaded = await loadWorkflow(deps.workspaceRoot, call.workflow);
      if (!loaded.ok) {
        return failure(
          action,
          loaded.reason === "missing"
            ? `No workflow named “${call.workflow}”.`
            : `Workflow “${call.workflow}” cannot be used: the file is unreadable, too large, or has a step that is not a recordable page action.`
        );
      }
      return runWorkflowSteps(loaded.workflow, host, run, deps.workspaceRoot);
    }
  }
}
