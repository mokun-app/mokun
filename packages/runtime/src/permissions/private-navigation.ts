import { AsyncLocalStorage } from "node:async_hooks";

import { parseNormalizedToolArguments } from "../tools/tool-arg-normalize.js";
import { resolveBrowserPermissionSubject } from "../tools/browser-pane/browser-pane-permission.js";
import { isPrivateNetworkHost } from "../tools/browser-verify/url-validation.js";

/**
 * A `browser` navigation to a device on the user's network is the user's
 * decision: the permission plane asks for it (a host-scoped allow rule or the
 * page already open on that host answers it), and the permission middleware
 * runs the approved call inside {@link withPrivateNavigationApproval}. The
 * approval is ambient — never a tool argument — so a model cannot grant it to
 * itself, and a caller with no permission channel never has it.
 */

function hostnameOf(url: string): string | undefined {
  return URL.canParse(url) ? new URL(url).hostname.toLowerCase() : undefined;
}

/** The private-network hosts a `browser` call opens other than the open page's own; empty for any other call. */
export function privateNavigationHostsOf(
  toolName: string,
  argumentsJson: string | undefined,
  openPageUrl: string | undefined,
  workspaceRoot?: string
): string[] {
  if (toolName !== "browser") return [];
  const args = parseNormalizedToolArguments(argumentsJson ?? "", { toolName });
  const subject = resolveBrowserPermissionSubject(args, openPageUrl, workspaceRoot);
  if (!subject.privateNavigation) return [];
  const open = openPageUrl ? hostnameOf(openPageUrl) : undefined;
  const hosts = subject.urls.flatMap((url) => {
    const host = hostnameOf(url);
    return host !== undefined && host !== open && isPrivateNetworkHost(host) ? [host] : [];
  });
  return [...new Set(hosts)];
}

/**
 * The private-network hosts a `browser` call that passed the plane may open:
 * the ones it asked for (or a host rule answered) and the open page's own,
 * which the page already being there answers. Empty for any other call.
 */
export function approvedPrivateNavigationHostsOf(
  toolName: string,
  argumentsJson: string | undefined,
  openPageUrl: string | undefined,
  workspaceRoot?: string
): string[] {
  if (toolName !== "browser") return [];
  const args = parseNormalizedToolArguments(argumentsJson ?? "", { toolName });
  const subject = resolveBrowserPermissionSubject(args, openPageUrl, workspaceRoot);
  const hosts = subject.urls.flatMap((url) => {
    const host = hostnameOf(url);
    return host !== undefined && isPrivateNetworkHost(host) ? [host] : [];
  });
  return [...new Set(hosts)];
}

const approvals = new AsyncLocalStorage<ReadonlySet<string>>();

/** Run `fn` with the user's approval to open these private-network hosts (none → no approval). */
export function withPrivateNavigationApproval<T>(
  hosts: readonly string[],
  fn: () => Promise<T>
): Promise<T> {
  return hosts.length > 0 ? approvals.run(new Set(hosts), fn) : fn();
}

/** True when the running call was approved to open the host of `url`. */
export function isPrivateNavigationApproved(url: string): boolean {
  const host = hostnameOf(url);
  return host !== undefined && approvals.getStore()?.has(host) === true;
}
