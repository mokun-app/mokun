/**
 * MCP Apps — the ONE host page every client renders (Mac WKWebView, Tauri
 * iframe). Clients are transports only: the page implements the MCP Apps
 * host side of the view protocol itself and forwards just four things to
 * the native host.
 *
 * The page is self-contained (inline style + script, no requests): the
 * readiness handshake must never wait on an external asset (a pending stylesheet blocked the bootstrap script → proxy
 * timeout). The view document runs in an opaque `sandbox="allow-scripts"`
 * iframe (`srcdoc`, no same-origin) with the deny-by-default CSP injected as
 * the first element of its head; the host page carries the same CSP.
 *
 * View → host (JSON-RPC 2.0 over postMessage), the subset implemented:
 *   - `ui/initialize` → `{ protocolVersion, hostInfo, hostCapabilities, hostContext }`
 *   - `ui/notifications/initialized` → host sends `ui/notifications/tool-input`
 *     `{ arguments }` then `ui/notifications/tool-result` (the preserved
 *     `CallToolResult`), once
 *   - `ui/notifications/size-changed` `{ height }` → native `size`
 *   - `tools/call` `{ name, arguments }` → native `callTool` → reply
 *   - `ui/open-link` `{ url }` → native `openLink` (http/https only, else `{ isError: true }`)
 *   - `ui/request-display-mode` → `{ mode: "inline" }`; `ping` → `{}`
 *   - `notifications/message` (logging) is accepted and dropped
 *   - anything else that is a request → error -32601 (incl. `ui/message`,
 *     `ui/update-model-context`, `resources/read`, sampling)
 *
 * Host page → native: `{ type: "mokun-mcp-app", kind: "ready" | "size" |
 * "callTool" | "openLink" | "error", … }` via
 * `window.webkit.messageHandlers.mokunMcpApp` (Mac) or `parent.postMessage`
 * (Tauri). Native → page: `window.__mokunMcpAppReply({ callId, result? , error? })`
 * or a parent message `{ type: "mokun-mcp-app-reply", callId, … }`.
 */
import {
  buildMcpAppCsp,
  type McpAppCspDomains
} from "../tools/artifact/artifact-network-policy.js";
import { MCP_APP_PROTOCOL_VERSION, type McpAppToolResult } from "../contracts/mcp-app-meta.js";

/** Native message handler name (Mac `WKScriptMessageHandler`). */
export const MCP_APP_NATIVE_HANDLER = "mokunMcpApp";
/** Envelope type on every page → native message. */
export const MCP_APP_NATIVE_MESSAGE_TYPE = "mokun-mcp-app";
/** Envelope type a postMessage host (Tauri) uses for replies. */
export const MCP_APP_NATIVE_REPLY_TYPE = "mokun-mcp-app-reply";
/** Milliseconds the view has to finish `ui/initialize` before the host reports an error. */
export const MCP_APP_INIT_TIMEOUT_MS = 10_000;

export class McpAppDocumentError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "McpAppDocumentError";
  }
}

function escapeAttribute(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}

/**
 * Put the CSP `<meta>` first in the view's head. Markup before `<html>` or
 * between `<html>` and `<head>` would run before the policy — rejected.
 */
export function secureMcpAppHtml(html: string, csp: string): string {
  const meta = `<meta http-equiv="Content-Security-Policy" content="${escapeAttribute(csp)}">`;
  const source = html.replace(/^\uFEFF/, "");
  const htmlTag = /<html(?:\s[^>]*)?>/i.exec(source);
  if (!htmlTag) return `<!doctype html><html><head>${meta}</head><body>${source}</body></html>`;
  const prefix = source.slice(0, htmlTag.index);
  if (!/^\s*(?:<!doctype\s+html[^>]*>)?\s*$/i.test(prefix)) {
    throw new McpAppDocumentError("The view document has markup before its <html> root.");
  }
  const htmlEnd = htmlTag.index + htmlTag[0].length;
  const headTag = /<head(?:\s[^>]*)?>/i.exec(source.slice(htmlEnd));
  if (headTag) {
    if (source.slice(htmlEnd, htmlEnd + headTag.index).trim()) {
      throw new McpAppDocumentError("The view document has markup before its <head>.");
    }
    const headEnd = htmlEnd + headTag.index + headTag[0].length;
    return `${source.slice(0, headEnd)}${meta}${source.slice(headEnd)}`;
  }
  return `${source.slice(0, htmlEnd)}<head>${meta}</head>${source.slice(htmlEnd)}`;
}

/** JSON inside an inline `<script>`: no `</script>`, no `<!--`, no line separators. */
function scriptJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(new RegExp(String.fromCharCode(0x2028), "g"), "\\u2028")
    .replace(new RegExp(String.fromCharCode(0x2029), "g"), "\\u2029");
}

/**
 * The host bootstrap. Plain ES2017 source (not a compiled function's
 * `toString()`), so bundlers cannot inject helpers into it.
 */
export const MCP_APP_HOST_BOOTSTRAP = `(function (config) {
  "use strict";
  var frame = document.getElementById("mokun-mcp-app-view");
  var initialized = false, delivered = false, readySent = false, nextCall = 1;
  var pending = {};
  function toNative(message) {
    message.type = "${MCP_APP_NATIVE_MESSAGE_TYPE}";
    try {
      var handlers = window.webkit && window.webkit.messageHandlers;
      if (handlers && handlers.${MCP_APP_NATIVE_HANDLER}) { handlers.${MCP_APP_NATIVE_HANDLER}.postMessage(message); return; }
    } catch (e) { /* fall through to the parent window */ }
    if (window.parent && window.parent !== window) window.parent.postMessage(message, "*");
  }
  function toView(message) {
    message.jsonrpc = "2.0";
    if (frame.contentWindow) frame.contentWindow.postMessage(message, "*");
  }
  function respond(id, result) { toView({ id: id, result: result }); }
  function fail(id, code, text) { toView({ id: id, error: { code: code, message: text } }); }
  function deliver() {
    if (delivered) return;
    delivered = true;
    toView({ method: "ui/notifications/tool-input", params: { arguments: config.toolInput } });
    toView({ method: "ui/notifications/tool-result", params: config.toolResult });
    if (!readySent) { readySent = true; toNative({ kind: "ready" }); }
  }
  function applyHeight(height) {
    var h = Math.max(24, Math.min(Math.ceil(height), 4000));
    frame.style.height = h + "px";
    toNative({ kind: "size", height: h });
  }
  function onView(data) {
    if (!data || typeof data !== "object" || data.jsonrpc !== "2.0" || typeof data.method !== "string") return;
    var id = data.id, params = data.params && typeof data.params === "object" ? data.params : {};
    var isRequest = id !== undefined && id !== null;
    switch (data.method) {
      case "ui/initialize":
        initialized = true;
        if (isRequest) respond(id, {
          protocolVersion: config.protocolVersion,
          hostInfo: config.hostInfo,
          hostCapabilities: { serverTools: {}, openLinks: {}, logging: {} },
          hostContext: config.hostContext
        });
        setTimeout(deliver, 1500);
        return;
      case "ui/notifications/initialized":
        deliver();
        return;
      case "ui/notifications/size-changed":
        var height = Number(params.height);
        if (isFinite(height) && height > 0) applyHeight(height);
        return;
      case "notifications/message":
        return;
      case "tools/call":
        if (!isRequest) return;
        var callId = "call-" + (nextCall++);
        pending[callId] = id;
        toNative({ kind: "callTool", callId: callId, name: String(params.name || ""),
          arguments: params.arguments && typeof params.arguments === "object" ? params.arguments : {} });
        return;
      case "ui/open-link":
        if (!isRequest) return;
        var url = typeof params.url === "string" ? params.url : "";
        if (/^https?:\\/\\//i.test(url)) { toNative({ kind: "openLink", url: url }); respond(id, {}); }
        else respond(id, { isError: true });
        return;
      case "ui/request-display-mode":
        if (isRequest) respond(id, { mode: "inline" });
        return;
      case "ping":
        if (isRequest) respond(id, {});
        return;
      default:
        if (isRequest) fail(id, -32601, "Method not found: " + data.method);
    }
  }
  function onReply(reply) {
    if (!reply || typeof reply !== "object") return;
    var id = pending[reply.callId];
    if (id === undefined) return;
    delete pending[reply.callId];
    if (reply.error) fail(id, -32000, String(reply.error.message || reply.error));
    else respond(id, reply.result || { content: [] });
  }
  window.__mokunMcpAppReply = onReply;
  window.addEventListener("message", function (event) {
    if (event.source === frame.contentWindow) { onView(event.data); return; }
    if (event.source === window.parent && window.parent !== window && event.data
      && event.data.type === "${MCP_APP_NATIVE_REPLY_TYPE}") onReply(event.data);
  });
  setTimeout(function () {
    if (!initialized) toNative({ kind: "error", message: "The view did not initialize within ${MCP_APP_INIT_TIMEOUT_MS / 1000} seconds." });
  }, ${MCP_APP_INIT_TIMEOUT_MS});
  frame.srcdoc = config.appHtml;
})`;

export interface McpAppHostPageInput {
  /** The view resource HTML as the server returned it. */
  appHtml: string;
  csp: McpAppCspDomains;
  /** Arguments of the tool call that produced the view. */
  toolInput: Record<string, unknown>;
  toolResult: McpAppToolResult;
  theme: "light" | "dark";
  toolName: string;
  hostVersion?: string;
}

/** The complete host page (one HTML string). Throws `McpAppDocumentError`. */
export function buildMcpAppHostPage(input: McpAppHostPageInput): string {
  const csp = buildMcpAppCsp(input.csp);
  const config = {
    appHtml: secureMcpAppHtml(input.appHtml, csp),
    toolInput: input.toolInput,
    toolResult: input.toolResult,
    protocolVersion: MCP_APP_PROTOCOL_VERSION,
    hostInfo: { name: "Mokun", version: input.hostVersion ?? "1.0.0" },
    hostContext: {
      theme: input.theme,
      displayMode: "inline",
      availableDisplayModes: ["inline"],
      platform: "desktop",
      toolInfo: { tool: { name: input.toolName } }
    }
  };
  return [
    '<!doctype html><html><head><meta charset="utf-8">',
    `<meta http-equiv="Content-Security-Policy" content="${escapeAttribute(csp)}">`,
    '<meta name="viewport" content="width=device-width,initial-scale=1">',
    "<style>html,body{margin:0;padding:0;background:transparent;overflow:hidden}",
    "#mokun-mcp-app-view{display:block;width:100%;height:160px;border:0;background:transparent}</style>",
    "</head><body>",
    '<iframe id="mokun-mcp-app-view" title="MCP App" sandbox="allow-scripts" referrerpolicy="no-referrer"></iframe>',
    `<script>${MCP_APP_HOST_BOOTSTRAP}(${scriptJson(config)});</script>`,
    "</body></html>"
  ].join("");
}
