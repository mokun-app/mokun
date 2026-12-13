/**
 * What the user allowed to leave the chat: hosts they said yes to in an egress
 * question, hosts opened for the chat's commands, and the open questions.
 */

import { MAX_OFFERED_CALLS } from "./ledger-support.js";
import { bareHost, hostNamedByUser } from "./user-named-hosts.js";

/**
 * Hosts the user allowed for this chat.
 * @provenance cap
 */
const MAX_ALLOWED_EGRESS_HOSTS = 256;

export class EgressGrants {
  /** Hosts the user said yes to in an egress question: given by the user for the rest of the chat. */
  private readonly allowedHosts = new Set<string>();
  /** Hosts the user opened for this chat's commands (a "reach this site" answer, the project's widening): as good as hosts they typed. */
  private readonly grantedHosts = new Set<string>();
  /** The hosts each open egress question (by call id) would allow. */
  private readonly offered = new Map<string, { hosts: string[]; urls: string[] }>();
  private readonly allowedUrls = new Set<string>();

  /** The egress question for this call names these hosts; a yes allows them. */
  offer(callId: string, hosts: readonly string[], urls: readonly string[] = []): void {
    this.offered.delete(callId);
    this.offered.set(callId, { hosts: [...hosts], urls: [...urls] });
    while (this.offered.size > MAX_OFFERED_CALLS) {
      this.offered.delete(this.offered.keys().next().value!);
    }
  }

  /** The user answered the call's egress question: yes keeps its hosts for the chat, no drops them. */
  settle(callId: string, allowed: boolean): void {
    const offered = this.offered.get(callId);
    this.offered.delete(callId);
    if (!allowed || !offered) return;
    for (const url of offered.urls) {
      if (this.allowedUrls.size >= MAX_ALLOWED_EGRESS_HOSTS) break;
      this.allowedUrls.add(url);
    }
    for (const host of offered.hosts) {
      if (this.allowedHosts.size >= MAX_ALLOWED_EGRESS_HOSTS) break;
      this.allowedHosts.add(bareHost(host));
    }
  }

  /** Every address the user answered yes for. */
  allowedAddresses(): string[] {
    return [...this.allowedUrls];
  }

  hasAllowedHost(host: string): boolean {
    return hostNamedByUser(host, this.allowedHosts);
  }

  /** The user opened these hosts for the chat's commands; the caller names them again on every call. */
  noteGranted(hosts: readonly string[]): void {
    for (const host of hosts) {
      if (this.grantedHosts.size >= MAX_ALLOWED_EGRESS_HOSTS) break;
      this.grantedHosts.add(bareHost(host));
    }
  }

  hasGrantedHost(host: string): boolean {
    return hostNamedByUser(host, this.grantedHosts);
  }
}
