/**
 * What a `browser` call acts on, for permission rules (`permission-rules.ts`)
 * and the "always allow on this host" offer. A batch is judged by every page
 * its steps land on, and any step that acts on page content keeps the whole
 * batch out of a plain host allow rule. A `run_workflow` is judged like the
 * batch of its stored steps ({@link withWorkflowSteps} puts them in the args).
 */

import { stringArg } from "./browser-pane-arg-values.js";
import { resolveBatchStepCalls } from "./browser-pane-batch.js";
import { resolveBrowserPaneCall, type BrowserPaneCall } from "./browser-pane-call.js";
import { normalizeBrowserPaneUrl } from "./browser-pane-url.js";
import { loadWorkflow } from "./browser-pane-workflows.js";
import { isPrivateNetworkHost } from "../browser-verify/url-validation.js";

export interface BrowserPermissionSubject {
  /** The page the call lands on: a navigation's destination, else the open page. */
  url?: string;
  /** Every page the call lands on, `url` first (a batch may navigate on). */
  urls: string[];
  /**
   * The call acts on the page's content rather than just its location — it
   * enters text or keys, or runs code (`evaluate`). A host allow rule covers it
   * only on a local dev host; elsewhere it takes the full-control rule.
   */
  textEntry: boolean;
  /** A navigation opens a device on the user's network other than the page already open. */
  privateNavigation: boolean;
}

/**
 * True when the call lands on pages and every one of them satisfies `accept`.
 * The only way to let a multi-page subject (a batch, a workflow) pass a check:
 * `subject.url` is the first page and says nothing about the later ones.
 */
export function everySubjectUrl(
  subject: BrowserPermissionSubject,
  accept: (url: string) => boolean
): boolean {
  return subject.urls.length > 0 && subject.urls.every(accept);
}

const TEXT_ENTRY_ACTIONS: ReadonlySet<string> = new Set([
  "type",
  "press",
  "evaluate",
  "run_workflow",
  "batch",
  "dialog",
  "upload"
]);

/** Typing, keys, code, a dialog's answer and files write into the page; `set_value` does unless it only flips a state. */
function entersText(call: BrowserPaneCall): boolean {
  if (call.action === "set_value") return typeof call.value !== "boolean";
  return TEXT_ENTRY_ACTIONS.has(call.action);
}

/** Running script with the page's sign-ins, or sending a local file out. */
const SENSITIVE_ACTIONS: ReadonlySet<string> = new Set(["evaluate", "upload"]);

/** True when the call, or any step of its batch or workflow, is one; an unreadable call counts. */
export function runsScriptOrSendsFiles(args: Record<string, unknown>): boolean {
  const call = resolveBrowserPaneCall(args);
  if (!call) return true;
  if (call.action !== "batch" && call.action !== "run_workflow") {
    return SENSITIVE_ACTIONS.has(call.action);
  }
  const stored = Array.isArray(args.steps) ? args.steps : [];
  const steps = resolveBatchStepCalls(call.action === "batch" ? (call.steps ?? []) : stored);
  return steps.length === 0 || steps.some((step) => !step || SENSITIVE_ACTIONS.has(step.action));
}

function destinationOf(call: BrowserPaneCall, workspaceRoot?: string): string | undefined {
  if ((call.action !== "navigate" && call.action !== "new_tab") || !call.url) return undefined;
  const normalized = normalizeBrowserPaneUrl(
    call.url,
    "user",
    workspaceRoot ? { workspaceRoot } : {}
  );
  return normalized.ok ? normalized.url : undefined;
}

function hostnameOf(url: string | undefined): string | undefined {
  return url && URL.canParse(url) ? new URL(url).hostname.toLowerCase() : undefined;
}

function reachesPrivateHost(urls: readonly string[], openPageUrl: string | undefined): boolean {
  const open = hostnameOf(openPageUrl);
  return urls.some((url) => {
    const host = hostnameOf(url);
    return host !== undefined && host !== open && isPrivateNetworkHost(host);
  });
}

function subjectOf(
  urls: string[],
  textEntry: boolean,
  openPageUrl: string | undefined,
  navigated: readonly string[]
): BrowserPermissionSubject {
  return {
    ...(urls[0] ? { url: urls[0] } : {}),
    urls,
    textEntry,
    privateNavigation: reachesPrivateHost(navigated, openPageUrl)
  };
}

function batchSubject(
  steps: readonly unknown[],
  openPageUrl: string | undefined,
  workspaceRoot: string | undefined
): BrowserPermissionSubject {
  const calls = resolveBatchStepCalls(steps);
  // A step that does not resolve fails the batch; until then it counts as text entry (closed).
  const textEntry = calls.length === 0 || calls.some((call) => !call || entersText(call));
  const navigated = calls
    .flatMap((call) => (call ? [destinationOf(call, workspaceRoot)] : []))
    .filter(isString);
  const first = calls[0];
  const landsOnOpenPage = !first || destinationOf(first, workspaceRoot) === undefined;
  const urls = [...(landsOnOpenPage && openPageUrl ? [openPageUrl] : []), ...navigated];
  return subjectOf([...new Set(urls)], textEntry, openPageUrl, navigated);
}

function isString(value: string | undefined): value is string {
  return value !== undefined;
}

/**
 * `run_workflow` args with the stored steps as `steps`, so every judge of the
 * call (rules, private-network approval, the ask) sees the pages it will touch
 * and whether it enters text. Whatever `steps` the model passed is replaced;
 * a workflow that cannot be loaded leaves none, which counts as text entry.
 */
export async function withWorkflowSteps(
  args: Record<string, unknown>,
  workspaceRoot: string | undefined
): Promise<Record<string, unknown>> {
  const call = resolveBrowserPaneCall(args);
  if (call?.action !== "run_workflow") return args;
  const loaded =
    call.workflow && workspaceRoot ? await loadWorkflow(workspaceRoot, call.workflow) : undefined;
  const steps = loaded?.ok
    ? loaded.workflow.steps.map((s) => ({ ...s.args, action: s.action }))
    : [];
  return { ...args, steps };
}

/** `workspaceRoot` resolves a scheme-less address that names a file there, as the handlers do. */
export function resolveBrowserPermissionSubject(
  rawArgs: Record<string, unknown>,
  openPageUrl: string | undefined,
  workspaceRoot?: string
): BrowserPermissionSubject {
  const call = resolveBrowserPaneCall(rawArgs);
  if (!call) return subjectOf([], false, openPageUrl, []);
  if (call.action === "batch") return batchSubject(call.steps ?? [], openPageUrl, workspaceRoot);
  if (call.action === "run_workflow") {
    return batchSubject(
      Array.isArray(rawArgs.steps) ? rawArgs.steps : [],
      openPageUrl,
      workspaceRoot
    );
  }
  const destination = destinationOf(call, workspaceRoot);
  if (call.action === "navigate" || call.action === "new_tab") {
    return subjectOf(
      destination ? [destination] : [],
      false,
      openPageUrl,
      destination ? [destination] : []
    );
  }
  return subjectOf(openPageUrl ? [openPageUrl] : [], entersText(call), openPageUrl, []);
}

/** The call runs in the user's own Chrome (`engine: "chrome"`), the one reading the handler and the permission plane share. */
export function isChromeEngineCall(args: Record<string, unknown>): boolean {
  return stringArg(args.engine) === "chrome";
}
