/**
 * True for a host name that can only reach this machine: `localhost`,
 * `*.localhost`, 127.0.0.0/8 and `::1` (bracketed or not). A leading cookie dot
 * is ignored. `.test`, `0.0.0.0` and LAN addresses are not loopback.
 */
import { noteSuppressedError } from "./unknown-error.js";

export function isLoopbackHostname(hostname: string): boolean {
  const host = hostname
    .trim()
    .toLowerCase()
    .replace(/^\./, "")
    .replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".localhost") || host === "::1") return true;
  const octets = host.split(".");
  return (
    octets.length === 4 &&
    octets.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255) &&
    octets[0] === "127"
  );
}

/** True when `rawUrl` is an http(s) URL on a loopback host. */
export function isLoopbackHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return (
      (parsed.protocol === "http:" || parsed.protocol === "https:") &&
      isLoopbackHostname(parsed.hostname)
    );
  } catch (error) {
    noteSuppressedError("loopback-host.isLoopbackHttpUrl", error, "probe");
    return false;
  }
}
