/**
 * Network policy for rendered artifacts (HTML / SVG / widgets) — one list for
 * every enforcement point:
 *
 *   - the egress destination policy (model-written URLs in rendered content),
 *   - the runtime's `GET /api/artifacts` response header (iOS companion),
 *   - the Mac `WKContentRuleList` and the Tauri interactive-preview CSP.
 *
 * Viewers load scripts / styles / fonts only from these library CDNs (their
 * request logs are not attacker-readable), never remote images, media or
 * fetch/XHR targets: an artifact cannot phone home when it is opened, whatever
 * an injected instruction wrote into it. Clients assert their copy against
 * `contracts/artifact-network-policy.json` (same pattern as the state-patch keys).
 */

import { classifyHostname, type HostClass } from "../../utils/host-address-class.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";

export const ARTIFACT_LIBRARY_HOSTS: readonly string[] = [
  "cdn.jsdelivr.net",
  "cdnjs.cloudflare.com",
  "unpkg.com",
  "esm.sh",
  "fonts.googleapis.com",
  "fonts.gstatic.com"
];

const libraryOrigins = ARTIFACT_LIBRARY_HOSTS.map((host) => `https://${host}`).join(" ");

/** CSP for any served / previewed artifact document. */
export const ARTIFACT_VIEWER_CSP = [
  "default-src 'self' data: blob:",
  `script-src 'self' 'unsafe-inline' 'unsafe-eval' data: blob: ${libraryOrigins}`,
  `style-src 'self' 'unsafe-inline' ${libraryOrigins}`,
  `font-src 'self' data: ${libraryOrigins}`,
  "img-src 'self' data: blob:",
  "media-src 'self' data: blob:",
  "connect-src 'none'",
  "frame-src 'none'",
  "object-src 'none'",
  "worker-src blob:",
  "webrtc 'block'",
  "form-action 'none'",
  "base-uri 'none'"
].join("; ");

/**
 * Policy of every served byte that is not a page (scripts, styles, data, XML,
 * images, downloads): navigated to directly it renders nothing active and
 * reaches nothing. A worker script loaded from such a response inherits it.
 */
export const ARTIFACT_INERT_CSP = "default-src 'none'; sandbox";

/** Documents a browser's own viewer renders; `sandbox` would keep that viewer from loading. */
const VIEWER_RENDERED_MIME = /^application\/pdf\b/i;

/** The CSP a served artifact response carries: pages get the viewer policy, everything else the inert one. */
export function artifactResponseCsp(mimeType: string): string {
  if (isRenderedArtifactMime(mimeType)) return ARTIFACT_VIEWER_CSP;
  return VIEWER_RENDERED_MIME.test(mimeType) ? "default-src 'none'" : ARTIFACT_INERT_CSP;
}

export function isArtifactLibraryHost(host: string): boolean {
  return ARTIFACT_LIBRARY_HOSTS.includes(host.toLowerCase());
}

/** Documents a viewer renders as a page (and therefore gets the viewer CSP). */
export function isRenderedArtifactMime(mimeType: string): boolean {
  return /^(?:text\/html|application\/xhtml\+xml|image\/svg\+xml)\b/i.test(mimeType);
}

/**
 * MCP App views (`ui://` resources, `mcp/mcp-app-view.ts`) are server-authored
 * documents rendered in an opaque sandboxed iframe. Unlike artifacts they may
 * declare their own origins in `_meta.ui.csp`; everything undeclared stays
 * denied (`default-src 'none'`). Only fixed HTTPS origins (or loopback HTTP
 * from a non-public server) are accepted, at most `MCP_APP_MAX_CSP_ORIGINS` per list — an entry that
 * fails validation is dropped, which only denies more.
 */
export interface McpAppCspDomains {
  connectDomains: string[];
  resourceDomains: string[];
  frameDomains: string[];
  baseUriDomains: string[];
}

export const MCP_APP_MAX_CSP_ORIGINS = 16; // @provenance cap

const LOOPBACK_HOSTNAMES = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * A declared origin as a CSP source, or null (paths, credentials, wildcards,
 * other schemes). A public server (the default when its class is unknown) never
 * yields plain http nor a loopback/private/link-local/metadata host, the same
 * rule `utils/url-guard.ts` applies to a public server's outbound URLs; names are
 * judged by spelling, not DNS.
 */
export function normalizeMcpAppCspOrigin(
  value: unknown,
  serverClass: HostClass = "public"
): string | null {
  if (typeof value !== "string" || value.length > 2_048 || /[\s;,'"*]/.test(value)) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch (error) {
    noteSuppressedError("artifact-network-policy.normalizeMcpAppCspOrigin", error, "probe");
    return null;
  }
  if (url.username || url.password || url.search || url.hash) return null;
  if (url.pathname !== "/" && url.pathname !== "") return null;
  const reachable = serverClass !== "public" || classifyHostname(url.hostname) === "public";
  if (url.protocol === "https:") return reachable ? url.origin : null;
  if (
    url.protocol === "http:" &&
    serverClass !== "public" &&
    LOOPBACK_HOSTNAMES.has(url.hostname)
  ) {
    return url.origin;
  }
  return null;
}

function originList(value: unknown, serverClass: HostClass): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const entry of value) {
    const origin = normalizeMcpAppCspOrigin(entry, serverClass);
    if (origin && !out.includes(origin)) out.push(origin);
    if (out.length >= MCP_APP_MAX_CSP_ORIGINS) break;
  }
  return out;
}

/** Validated origins from a resource's `_meta.ui.csp` (absent → all empty). */
export function parseMcpAppCspDomains(
  csp: unknown,
  serverClass: HostClass = "public"
): McpAppCspDomains {
  const record =
    csp && typeof csp === "object" && !Array.isArray(csp) ? (csp as Record<string, unknown>) : {};
  return {
    connectDomains: originList(record.connectDomains, serverClass),
    resourceDomains: originList(record.resourceDomains, serverClass),
    frameDomains: originList(record.frameDomains, serverClass),
    baseUriDomains: originList(record.baseUriDomains, serverClass)
  };
}

/** Deny-by-default CSP for an MCP App view and its host page. */
export function buildMcpAppCsp(domains: McpAppCspDomains): string {
  const resources = domains.resourceDomains.join(" ");
  const withResources = (base: string) => (resources ? `${base} ${resources}` : base);
  const orNone = (origins: string[]) => (origins.length ? origins.join(" ") : "'none'");
  return [
    "default-src 'none'",
    `script-src ${withResources("'unsafe-inline'")}`,
    `style-src ${withResources("'unsafe-inline'")}`,
    `img-src ${withResources("data: blob:")}`,
    `font-src ${withResources("data:")}`,
    `media-src ${withResources("data: blob:")}`,
    `connect-src ${orNone(domains.connectDomains)}`,
    `frame-src ${orNone(domains.frameDomains)}`,
    `base-uri ${orNone(domains.baseUriDomains)}`,
    "object-src 'none'",
    "form-action 'none'"
  ].join("; ");
}
