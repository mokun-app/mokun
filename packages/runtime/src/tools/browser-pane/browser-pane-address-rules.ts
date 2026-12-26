/**
 * The address rules behind `BrowserPaneNetworkGuard`: who may reach this
 * machine's loopback, what a connection's real peer address may be, and how
 * long a DNS verdict lives. Pure of Playwright, so the rules read on their own.
 */

import { classifyHostname, classifyIpAddress } from "../../utils/host-address-class.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

/**
 * How long a host's DNS verdict is reused: a page fires its requests to one
 * host within a load, and a rebinding name must be asked again soon after.
 * @provenance design
 */
const VERDICT_TTL_MS = 5_000;

/**
 * Most verdicts kept before the expired ones are swept.
 * @provenance cap
 */
const MAX_VERDICTS = 256;

export function hostKeyOf(rawUrl: string): string | null {
  try {
    return new URL(rawUrl).hostname.toLowerCase().replace(/^\[|\]$/g, "");
  } catch (error) {
    noteSuppressedError("browser-pane-address-rules.hostKeyOf", error, "probe");
    return null;
  }
}

/** The origin of an http(s) address; undefined for anything else. */
export function originOf(rawUrl: string): string | undefined {
  try {
    const url = new URL(rawUrl);
    return url.protocol === "http:" || url.protocol === "https:" ? url.origin : undefined;
  } catch (error) {
    noteSuppressedError("browser-pane-address-rules.originOf", error, "probe");
    return undefined;
  }
}

/** A host that names this machine by spelling: `localhost`, `*.localhost`, 127/8, `::1`. */
export function isLoopbackSpelling(host: string): boolean {
  return classifyHostname(host) === "loopback";
}

/** Who makes a request: nobody (the agent's or user's own navigation) or a page, whose address may be unknown. */
export interface Requester {
  /** `undefined`: a navigation the agent or user asked for; `null`: the initiating page cannot be told. */
  pageUrl?: string | null;
  /** The request loads the top-level document of a tab. */
  mainFrameNavigation?: boolean | undefined;
}

/**
 * Whether a request to a loopback address may go on. A page reaches loopback
 * when it is served from this machine (loopback, a local file) or from a host
 * the user typed or approved; a top-level navigation also when the user or
 * agent has opened that origin. A requester that cannot be told fails closed.
 */
export function loopbackReachable(
  requester: Requester,
  target: string,
  trusted: ReadonlySet<string>,
  opened: ReadonlySet<string>
): boolean {
  const { pageUrl } = requester;
  if (pageUrl === undefined) return true;
  const origin = originOf(target);
  if (requester.mainFrameNavigation && origin !== undefined && opened.has(origin)) return true;
  if (pageUrl === null) return false;
  if (pageUrl.startsWith("file:")) return true;
  const host = hostKeyOf(pageUrl);
  return host !== null && (isLoopbackSpelling(host) || trusted.has(host));
}

/**
 * The reason a connection's peer address is not one this host may be served
 * from, else undefined: a loopback name answers from loopback, any other name
 * from public space.
 */
export function refusedPeer(host: string, peerAddress: string): string | undefined {
  const peer = classifyIpAddress(peerAddress);
  if (peer === "public") return isLoopbackSpelling(host) ? PEER_REASON : undefined;
  if (peer === "loopback" && isLoopbackSpelling(host)) return undefined;
  return PEER_REASON;
}

const PEER_REASON =
  "The page's host answered from an address on this machine or its network; the connection was stopped.";

interface Entry<T> {
  value: Promise<T>;
  expires: number;
}

/** Verdicts by key that expire, and that a caller may decline to keep (a failed lookup proves nothing). */
export class VerdictCache<T> {
  private readonly entries = new Map<string, Entry<T>>();

  get(key: string, produce: () => Promise<{ value: T; keep: boolean }>): Promise<T> {
    const now = Date.now();
    const hit = this.entries.get(key);
    if (hit && hit.expires > now) return hit.value;
    if (this.entries.size >= MAX_VERDICTS) this.sweep(now);
    const made = produce();
    const value = made.then((result) => {
      if (!result.keep && this.entries.get(key)?.value === value) this.entries.delete(key);
      return result.value;
    });
    this.entries.set(key, { value, expires: now + VERDICT_TTL_MS });
    return value;
  }

  forget(key: string): void {
    this.entries.delete(key);
  }

  clear(): void {
    this.entries.clear();
  }

  private sweep(now: number): void {
    for (const [key, entry] of this.entries) if (entry.expires <= now) this.entries.delete(key);
  }
}
