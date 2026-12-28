import { AsyncLocalStorage } from "node:async_hooks";

import { getShellSandboxRuntimeConfig } from "../../sandbox/sandbox-runtime-config.js";
import { isOsShellSandboxActive } from "../../sandbox/sandbox-platform.js";

/**
 * A tool that runs model-written code (`executesCode` in `tool-effects.ts`)
 * without an OS sandbox owes the user a question: the permission middleware
 * asks it as a forced dialog and runs the approved call inside
 * {@link withUnsandboxedCodeApproval}. The approval is ambient — never a tool
 * argument — so a model cannot grant it to itself, and a caller with no
 * permission channel never has it. `mode: off` is the user's own decision to
 * run unsandboxed everywhere, so it needs no per-call answer.
 */
const approvals = new AsyncLocalStorage<true>();

export function withUnsandboxedCodeApproval<T>(fn: () => Promise<T>): Promise<T> {
  return approvals.run(true, fn);
}

/** Model code would run with no OS containment and without the user's `mode: off` opt-out. */
export function unsandboxedCodeNeedsApproval(): boolean {
  return getShellSandboxRuntimeConfig().mode !== "off" && !isOsShellSandboxActive();
}

/** The user approved this very call to run code without the OS sandbox around it. */
export function codeOutsideSandboxApproved(): boolean {
  return approvals.getStore() === true;
}

/** Whether the running call may execute model code without OS containment. */
export function unsandboxedCodeAllowed(): boolean {
  return codeOutsideSandboxApproved() || !unsandboxedCodeNeedsApproval();
}
