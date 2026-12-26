import { AsyncLocalStorage } from "node:async_hooks";

import { isLoopbackHostname } from "../../utils/loopback-host.js";
import { resolveShellTaskHandlerName } from "../shell/shell-task-actions.js";
import { parseNormalizedToolArguments } from "../../agent/dialect/tool-arg-normalize.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

/**
 * Two read-only-looking tools can reach beyond this machine: a verify run that
 * starts from the pane's sign-ins, and a readiness probe fetched from the
 * runtime process. Both are local-only by default; a non-local target is the
 * user's decision, asked per call by the permission middleware, which then
 * runs the tool inside {@link withEgressApproval}. The approval is ambient —
 * never a tool argument — so a model cannot grant it to itself.
 */
export type EgressKind = "signed_in_state" | "url_probe";

export interface EgressAsk {
  kind: EgressKind;
  /** The exact URL the call names (what the dialog shows and the handler compares). */
  url: string;
}

function nonLocalHttpUrl(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const url = raw.trim();
  try {
    const parsed = new URL(url);
    const http = parsed.protocol === "http:" || parsed.protocol === "https:";
    return http && !isLoopbackHostname(parsed.hostname) ? url : undefined;
  } catch (error) {
    noteSuppressedError("egress-approval.nonLocalHttpUrl", error, "probe");
    return undefined;
  }
}

/** The egress question a call owes the user, or undefined when it stays on this machine. */
export function egressAskOf(toolName: string, argumentsJson: string): EgressAsk | undefined {
  if (
    toolName !== "workspace_browser_verify" &&
    toolName !== "shell_task" &&
    toolName !== "shell_wait"
  ) {
    return undefined;
  }
  const args = parseNormalizedToolArguments(argumentsJson ?? "", { toolName });
  if (toolName === "workspace_browser_verify") {
    const url = args.storage_state === "session" ? nonLocalHttpUrl(args.url) : undefined;
    return url ? { kind: "signed_in_state", url } : undefined;
  }
  const waits =
    toolName === "shell_wait" || resolveShellTaskHandlerName(args.action) === "shell_wait";
  const waitFor = typeof args.wait_for === "string" ? args.wait_for.trim() : "";
  const wantsUrl = waitFor === "url" || (waitFor === "" && typeof args.url === "string");
  const url = waits && wantsUrl ? nonLocalHttpUrl(args.url) : undefined;
  return url ? { kind: "url_probe", url } : undefined;
}

const approvals = new AsyncLocalStorage<EgressAsk>();

/** Run `fn` with the user's approval for `ask` (no approval when `ask` is undefined). */
export function withEgressApproval<T>(
  ask: EgressAsk | undefined,
  fn: () => Promise<T>
): Promise<T> {
  return ask ? approvals.run(ask, fn) : fn();
}

/** True when the user approved exactly this kind of egress to exactly this URL for the running call. */
export function isEgressApproved(kind: EgressKind, url: string): boolean {
  const approved = approvals.getStore();
  return approved?.kind === kind && approved.url === url.trim();
}
