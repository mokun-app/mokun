/** Strip `/v1` suffixes so llama-server native routes (`/props`, `/slots`) resolve. */
import { noteSuppressedError } from "../utils/unknown-error.js";
import { isLocalProvider } from "./provider-registry.js";
import { trimTrailing } from "../utils/char-trim.js";

export function providerServerRoot(baseUrl: string): string {
  return trimTrailing(baseUrl.replace(/\/v\d+\/?$/i, ""), "/");
}

/**
 * True when the provider base URL targets the local machine (loopback).
 * Remote LAN/VPN hosts must use streaming tool calls so idle TCP sessions are
 * kept alive while the model generates large tool payloads.
 */
export function isLoopbackProviderUrl(baseUrl: string): boolean {
  try {
    const hostname = providerHostname(baseUrl);
    // 127.0.0.0/8 is loopback as a whole. 0.0.0.0 is what a local server prints
    // as its listen address; as a destination it reaches this machine or nothing.
    return (
      hostname === "localhost" ||
      hostname === "::1" ||
      hostname === "0.0.0.0" ||
      /^127(\.\d{1,3}){3}$/.test(hostname)
    );
  } catch (error) {
    noteSuppressedError("provider-url-utils.isLoopbackProviderUrl", error, "probe");
    return false;
  }
}

/**
 * A base URL as a user may type it (`127.0.0.1:8080/v1`, `localhost:1234/v1`,
 * `api.example.com/v1`) made fetchable: a missing scheme becomes `http` for a
 * local serving stack or a self-hosted host, `https` for anything else. Empty
 * stays empty; a URL that already names a scheme is only trimmed.
 */
export function normalizeProviderBaseUrl(raw: string, provider?: string): string {
  const trimmed = raw.trim();
  if (!trimmed || /^[a-z][a-z\d+.-]*:\/\//i.test(trimmed)) return trimmed;
  const bare = trimmed.replace(/^\/+/, "");
  const plain = isLocalProvider(provider) || isSelfHostedProviderUrl(`http://${bare}`);
  return `${plain ? "http" : "https"}://${bare}`;
}

function isPrivateOrLinkLocalIpv4(hostname: string): boolean {
  const octets = hostname.split(".").map((part) => Number(part));
  if (
    octets.length !== 4 ||
    octets.some((part) => !Number.isInteger(part) || part < 0 || part > 255)
  ) {
    return false;
  }
  const a = octets[0] ?? -1;
  const b = octets[1] ?? -1;
  return (
    a === 10 ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 169 && b === 254)
  );
}

/** A literal private / link-local address: RFC 1918 and 169.254/16, IPv6 fe80::/10 and fc00::/7. */
function isPrivateNetworkHost(hostname: string): boolean {
  if (hostname.includes(":")) return /^(fe[89ab]|f[cd])[0-9a-f]{0,2}:/.test(hostname);
  return isPrivateOrLinkLocalIpv4(hostname);
}

function providerHostname(baseUrl: string): string {
  return new URL(baseUrl).hostname.toLowerCase().replace(/^\[|\]$/g, "");
}

/** Local serving stacks may be reached through private/LAN addresses. */
export function isLocalServingProviderUrl(baseUrl: string, provider?: string): boolean {
  if (isLoopbackProviderUrl(baseUrl)) return true;
  if (!isLocalProvider(provider)) return false;
  try {
    return isPrivateNetworkHost(providerHostname(baseUrl));
  } catch (error) {
    noteSuppressedError("provider-url-utils.isLocalServingProviderUrl", error, "probe");
    return false;
  }
}

/**
 * True for a server on this machine or a private network (LAN, link-local,
 * CGNAT / tailnet, `.local`) — a self-hosted stack whatever the provider
 * setting says, never a hosted API.
 */
export function isSelfHostedProviderUrl(baseUrl: string): boolean {
  if (isLoopbackProviderUrl(baseUrl)) return true;
  try {
    const hostname = providerHostname(baseUrl);
    if (isPrivateNetworkHost(hostname)) return true;
    const [a, b] = hostname.split(".").map((part) => Number(part));
    const tailnet =
      /^\d+(\.\d+){3}$/.test(hostname) && a === 100 && b !== undefined && b >= 64 && b <= 127;
    return tailnet || hostname.endsWith(".local");
  } catch (error) {
    noteSuppressedError("provider-url-utils.isSelfHostedProviderUrl", error, "probe");
    return false;
  }
}
