import { isIP } from "node:net";
import { Resolver } from "node:dns/promises";
import type { NetworkInterfaceInfo } from "node:os";

import { isPrivateIpv4 } from "../tools/browser-verify/url-validation.js";
import { isLoopbackHostname } from "../utils/loopback-host.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

export type NetworkInterfaces = Record<string, NetworkInterfaceInfo[] | undefined>;

interface ListenerInput {
  bindHost: string;
  interfaces: NetworkInterfaces;
}

function isUsableIpv4(address: string): boolean {
  return isIP(address) === 4 && !/^(127\.|169\.254\.|0\.0\.0\.0$)/.test(address);
}

/** The IPv4 addresses the listener answers on, LAN first, then VPN / tailnet / CGNAT ones. */
export function listenerAddresses(input: ListenerInput): string[] {
  const { bindHost } = input;
  if (isLoopbackHostname(bindHost)) return [];
  const wildcard = bindHost === "0.0.0.0" || bindHost === "::";
  const addresses = wildcard
    ? Object.values(input.interfaces)
        .flatMap((list) => list ?? [])
        .filter((info) => info.family === "IPv4" && !info.internal)
        .map((info) => info.address)
    : [bindHost];
  const usable = [...new Set(addresses.filter(isUsableIpv4))];
  return [
    ...usable.filter((address) => isPrivateIpv4(address)),
    ...usable.filter((address) => !isPrivateIpv4(address))
  ];
}

/**
 * Every origin the companion listener answers on: what the phone may try. A
 * non-private address with a DNS name (a tailnet's MagicDNS name) is listed by
 * name before the bare address, because iOS refuses the self-signed
 * certificate on a non-private address but lets it through on a name its app
 * declares a domain exception for.
 */
export function listenerEndpoints(
  input: ListenerInput & { port: number; names?: ReadonlyMap<string, string> }
): string[] {
  const hosts = listenerAddresses(input).flatMap((address) => {
    const name = isPrivateIpv4(address) ? undefined : input.names?.get(address);
    return name ? [name, address] : [address];
  });
  return [...new Set(hosts)].map((host) => `https://${host}:${input.port}`);
}

/** A multi-label DNS name without the root dot, or null. */
function dnsName(raw: string): string | null {
  const name = raw.replace(/\.$/, "").toLowerCase();
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(name) ? name : null;
}

/** One reverse-DNS round per address; a slow resolver only delays the name, never the listener. @provenance cap */
const REVERSE_LOOKUP_TIMEOUT_MS = 2_000;

/**
 * Asks every configured resolver on its own and takes the first name: a second
 * VPN that puts its resolver first answers "no such name" for a tailnet
 * address, and one resolver object would stop at that answer.
 */
function systemReverse(): (address: string) => Promise<string[]> {
  return (address) =>
    Promise.any(
      // A new resolver reads the system's servers as they are now; VPNs come and go.
      new Resolver().getServers().map(async (server) => {
        const resolver = new Resolver({ timeout: REVERSE_LOOKUP_TIMEOUT_MS, tries: 1 });
        resolver.setServers([server]);
        const names = await resolver.reverse(address);
        if (names.length === 0) throw new Error(`no name from ${server}`);
        return names;
      })
    );
}

/**
 * Reverse-DNS names of the listener's non-private addresses, refreshed in the
 * background: readers take the last answer, so a request never waits on DNS.
 * A lookup that fails keeps the address's last name; only an answer without a
 * name drops it.
 */
export class ListenerHostNames {
  private names: ReadonlyMap<string, string> = new Map();
  private pending: Promise<void> | null = null;

  constructor(private readonly reverse: (address: string) => Promise<string[]> = systemReverse()) {}

  get current(): ReadonlyMap<string, string> {
    return this.names;
  }

  /** Looks the addresses up again; concurrent calls share one round. Never rejects. */
  refresh(addresses: readonly string[]): Promise<void> {
    this.pending ??= this.lookUp(addresses.filter((address) => !isPrivateIpv4(address))).finally(
      () => {
        this.pending = null;
      }
    );
    return this.pending;
  }

  private async lookUp(addresses: readonly string[]): Promise<void> {
    const found = await Promise.all(
      addresses.map(async (address) => {
        try {
          const name = (await this.reverse(address)).map(dnsName).find((entry) => entry !== null);
          return name ? ([address, name] as const) : null;
        } catch (error) {
          noteSuppressedError("companion-endpoints.reverse", error, "probe");
          const last = this.names.get(address);
          return last ? ([address, last] as const) : null;
        }
      })
    );
    this.names = new Map(found.filter((entry) => entry !== null));
  }
}
