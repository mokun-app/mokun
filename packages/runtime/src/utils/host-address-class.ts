/**
 * Which reserved address space an IP literal or a hostname falls in, without
 * DNS.
 */
import { BlockList, isIP } from "node:net";

export type HostClass = "loopback" | "private" | "link-local" | "metadata" | "public";

export const METADATA_HOSTNAMES = new Set(["metadata.google.internal"]);

/** One reserved address block with the class MCP trust decisions use and the reason web fetches show. */
interface AddressRange {
  cls: Exclude<HostClass, "public">;
  reason: string;
  list: BlockList;
}

type Net = readonly [address: string, prefix: number];

const RANGES: AddressRange[] = [];

/**
 * Registers blocks that share one verdict. An IPv4 block also blocks the same
 * block inside the IPv6 families that carry an IPv4 address (6to4 `2002::/16`,
 * NAT64 `64:ff9b::/96`, IPv4-compatible `::/96`); IPv4-mapped IPv6 is folded
 * onto the IPv4 rules by `BlockList` itself.
 */
function addRange(cls: AddressRange["cls"], reason: string, nets: readonly Net[]): void {
  const list = new BlockList();
  for (const [address, prefix] of nets) {
    if (isIP(address) !== 4) {
      list.addSubnet(address, prefix, "ipv6");
      continue;
    }
    list.addSubnet(address, prefix, "ipv4");
    const [a, b, c, d] = address.split(".").map(Number) as [number, number, number, number];
    const groups = `${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
    list.addSubnet(`2002:${groups}::`, 16 + prefix, "ipv6");
    list.addSubnet(`64:ff9b::${groups}`, 96 + prefix, "ipv6");
    list.addSubnet(`::${groups}`, 96 + prefix, "ipv6");
  }
  RANGES.push({ cls, reason, list });
}

// First match wins: cloud metadata addresses sit inside link-local, shared and
// unique-local space and keep that block's wording.
const LINK_LOCAL_V4 = "Requests to link-local/metadata addresses are not allowed.";
const SHARED_V4 = "Requests to shared (carrier-grade NAT) addresses are not allowed.";
const PRIVATE_V4 = "Requests to private IP ranges are not allowed.";
const LOOPBACK_REASON = "Requests to loopback addresses are not allowed.";
const UNIQUE_LOCAL = "Requests to unique-local (private) IPv6 addresses are not allowed.";
addRange("metadata", LINK_LOCAL_V4, [["169.254.169.254", 32]]);
addRange("metadata", SHARED_V4, [["100.100.100.200", 32]]);
addRange("metadata", UNIQUE_LOCAL, [["fd00:ec2::254", 128]]);
addRange("loopback", LOOPBACK_REASON, [
  ["127.0.0.0", 8],
  ["::1", 128]
]);
addRange("private", LOOPBACK_REASON, [["::", 128]]);
addRange("link-local", LINK_LOCAL_V4, [["169.254.0.0", 16]]);
addRange("link-local", "Requests to link-local addresses are not allowed.", [["fe80::", 10]]);
addRange("private", "Requests to 0.0.0.0/8 are not allowed.", [["0.0.0.0", 8]]);
addRange("private", PRIVATE_V4, [
  ["10.0.0.0", 8],
  ["172.16.0.0", 12],
  ["192.168.0.0", 16]
]);
addRange("private", SHARED_V4, [["100.64.0.0", 10]]);
addRange("private", "Requests to IETF protocol addresses are not allowed.", [["192.0.0.0", 24]]);
addRange("private", "Requests to benchmarking address ranges are not allowed.", [
  ["198.18.0.0", 15]
]);
addRange("private", "Requests to multicast and reserved addresses are not allowed.", [
  ["224.0.0.0", 3]
]);
addRange("private", UNIQUE_LOCAL, [["fc00::", 7]]);
addRange("private", "Requests to multicast addresses are not allowed.", [["ff00::", 8]]);
addRange("private", "Requests to local-use NAT64 addresses are not allowed.", [
  ["64:ff9b:1::", 48]
]);
addRange("private", "Requests to Teredo tunnel addresses are not allowed.", [["2001::", 32]]);

export function bareHost(hostname: string): string {
  return hostname.replace(/^\[|\]$/g, "").toLowerCase();
}

/** The reserved block an IP literal falls in, or undefined for a public (or non-IP) address. */
export function addressRangeOf(address: string): { cls: HostClass; reason: string } | undefined {
  const ip = bareHost(address).split("%")[0] ?? "";
  const family = isIP(ip);
  if (family === 0) return undefined;
  const type = family === 4 ? "ipv4" : "ipv6";
  return RANGES.find((range) => range.list.check(ip, type));
}

/** Address class of an IP literal (IPv4-mapped IPv6 included). */
export function classifyIpAddress(address: string): HostClass {
  return addressRangeOf(address)?.cls ?? "public";
}

/** Class of a URL hostname without DNS: literals, `localhost`, metadata names. */
export function classifyHostname(hostname: string): HostClass {
  const host = bareHost(hostname);
  if (METADATA_HOSTNAMES.has(host)) return "metadata";
  if (host === "localhost" || host.endsWith(".localhost")) return "loopback";
  return classifyIpAddress(host);
}
