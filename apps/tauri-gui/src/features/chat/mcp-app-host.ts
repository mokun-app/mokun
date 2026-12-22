/**
 * MCP Apps host seam for the turn rail. The runtime owns the view protocol,
 * the CSP and the sandbox (`packages/runtime/src/mcp/mcp-app-host-page.ts`);
 * the client only frames the runtime-built page and relays its four
 * messages: `ready`, `size`, `callTool`, `openLink` (plus `error`).
 */
import { createContext, useContext } from "react";
import { isRecord } from "../../domain/is-record.js";
import { uiText } from "../../i18n/ui-text.js";
import { trimTrailing } from "../../domain/char-trim.js";

export interface McpAppToolReply {
  result?: unknown;
  error?: { message: string };
}

export type McpAppViewOutcome =
  { ok: true; html: string; prefersBorder: boolean } | { ok: false; error: string };

export interface McpAppHostActions {
  /** Runtime `getMcpAppView` — the page for a completed step; the tool is not re-run. */
  getView: (toolCallId: string, theme: "light" | "dark") => Promise<McpAppViewOutcome>;
  /** Runtime `callMcpAppTool` — read-only tools of the view's own server only. */
  callTool: (
    toolCallId: string,
    name: string,
    args: Record<string, unknown>
  ) => Promise<McpAppToolReply>;
  /** Stage the page natively; resolves to the URL the iframe frames. */
  stageView: (html: string) => Promise<string>;
  releaseView: (url: string) => void;
  /** http(s) only — the native opener re-checks the scheme. */
  openExternal: (url: string) => void;
}

export const McpAppHostContext = createContext<McpAppHostActions | null>(null);

export function useMcpAppHost(): McpAppHostActions | null {
  return useContext(McpAppHostContext);
}

/** Runtime `MCP_APP_NATIVE_MESSAGE_TYPE` / `MCP_APP_NATIVE_REPLY_TYPE`. */
export const MCP_APP_PAGE_MESSAGE = "mokun-mcp-app";
export const MCP_APP_PAGE_REPLY = "mokun-mcp-app-reply";

export type McpAppPageMessage =
  | { kind: "ready" }
  | { kind: "size"; height: number }
  | { kind: "callTool"; callId: string; name: string; arguments: Record<string, unknown> }
  | { kind: "openLink"; url: string }
  | { kind: "error"; message: string };

/** Narrow a page → host message; anything else is ignored. */
export function readMcpAppPageMessage(data: unknown): McpAppPageMessage | null {
  if (!isRecord(data) || data.type !== MCP_APP_PAGE_MESSAGE) return null;
  switch (data.kind) {
    case "ready":
      return { kind: "ready" };
    case "size":
      return typeof data.height === "number" && Number.isFinite(data.height)
        ? { kind: "size", height: data.height }
        : null;
    case "callTool":
      return typeof data.callId === "string" && typeof data.name === "string"
        ? {
            kind: "callTool",
            callId: data.callId,
            name: data.name,
            arguments: isRecord(data.arguments) ? data.arguments : {}
          }
        : null;
    case "openLink":
      return typeof data.url === "string" ? { kind: "openLink", url: data.url } : null;
    case "error":
      return {
        kind: "error",
        message: typeof data.message === "string" ? data.message : uiText("chat.mcpApp.failed")
      };
    default:
      return null;
  }
}

export const MCP_APP_MIN_HEIGHT = 48;
export const MCP_APP_MAX_HEIGHT = 1_200;
export const MCP_APP_INITIAL_HEIGHT = 160;

export function clampMcpAppHeight(height: number): number {
  return Math.min(Math.max(Math.ceil(height), MCP_APP_MIN_HEIGHT), MCP_APP_MAX_HEIGHT);
}

export function isWebLink(url: string): boolean {
  try {
    const protocol = new URL(url).protocol;
    return protocol === "https:" || protocol === "http:";
  } catch {
    return false;
  }
}

/** Loopback, link-local, private and CGNAT hosts: a view never opens these (a GET at a local service is a CSRF). */
function isLocalNetworkHost(hostname: string): boolean {
  const host = trimTrailing(hostname.toLowerCase().replace(/^\[|\]$/g, ""), ".");
  if (
    host === "" ||
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local")
  ) {
    return true;
  }
  if (host.includes(":")) return isLocalIpv6(host);
  const octets = host.split(".").map(Number);
  if (octets.every((n) => Number.isInteger(n))) return isLocalIpv4(octets);
  // A dotless name (`router`, `nas`) only resolves through the LAN's search domain.
  return !host.includes(".") || INTRANET_SUFFIXES.some((suffix) => host.endsWith(suffix));
}

const INTRANET_SUFFIXES = [".lan", ".home.arpa", ".internal", ".intranet", ".corp", ".private"];

function isLocalIpv4(octets: number[]): boolean {
  if (octets.length !== 4 || octets.some((n) => !Number.isInteger(n))) return false;
  const [a = -1, b = -1] = octets;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168)
  );
}

function isLocalIpv6(host: string): boolean {
  if (host === "::1" || host === "::" || /^f[cd][0-9a-f]{2}:/.test(host)) return true;
  if (/^fe[89ab][0-9a-f]:/.test(host)) return true;
  // The URL parser writes an IPv4-mapped address as ::ffff:7f00:1, a NAT64 one as 64:ff9b::7f00:1.
  const mapped = /^(?:::ffff:|64:ff9b::)([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(host);
  if (!mapped) return false;
  const hi = parseInt(mapped[1] ?? "", 16);
  const lo = parseInt(mapped[2] ?? "", 16);
  return isLocalIpv4([hi >> 8, hi & 0xff, lo >> 8, lo & 0xff]);
}

export type McpAppLinkDecision = "open" | "confirm" | "refuse";

/**
 * A view asked to open `url`: only web links to public hosts, straight away
 * right after the person's own input in the view, else after a confirmation
 * that shows the whole address (Swift `ArtifactLinkRule.pageRequestedOpen`).
 */
export function decideMcpAppOpenLink(url: string, activated: boolean): McpAppLinkDecision {
  if (!isWebLink(url) || isLocalNetworkHost(new URL(url).hostname)) return "refuse";
  return activated ? "open" : "confirm";
}

/** The window has a recent click or key press (activation inside the framed view counts for its ancestors). */
export function hasRecentUserActivation(): boolean {
  return typeof navigator !== "undefined" && navigator.userActivation?.isActive === true;
}
