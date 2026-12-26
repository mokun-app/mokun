import { noteSuppressedError } from "./unknown-error.js";

/**
 * Shared MCP CallToolResult → model string formatting.
 * Honors MCP `isError` so soft application failures trip `isToolError`.
 *
 * Some MCP proxies return a *stringified* CallToolResult envelope as a single
 * text block (`{"content":[{"type":"text","text":"<payload>"}]}`). That shape
 * also appears in older `.mokun/tool-output` archives. Unwrapping is a single
 * mechanism so formatters and `run_analysis` both see the real payload.
 *
 * `structuredContent` + `outputSchema` ride the existing dual-channel trailer
 * (model JSON attachment). `mcp_*` stays airlock **observe** — a schema miss
 * is a note, not a failed tool.
 */

export interface McpContentBlock {
  type: string;
  [key: string]: unknown;
}

/** MCP content-block types we recognize when detecting a nested envelope. */
const MCP_CONTENT_BLOCK_TYPES = new Set(["text", "image", "resource", "resource_link", "audio"]);

function isMcpContentEnvelope(
  value: unknown
): value is { content: McpContentBlock[]; isError?: boolean } {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const content = (value as { content?: unknown }).content;
  if (!Array.isArray(content) || content.length === 0) return false;
  let hasText = false;
  for (const block of content) {
    if (!block || typeof block !== "object" || Array.isArray(block)) return false;
    const type = (block as { type?: unknown }).type;
    if (typeof type !== "string" || !MCP_CONTENT_BLOCK_TYPES.has(type)) return false;
    if (type === "text" && typeof (block as { text?: unknown }).text === "string") {
      hasText = true;
    }
  }
  return hasText;
}

/**
 * If `text` is a stringified MCP CallToolResult (or nested ones), return the
 * joined text-block payload. Non-envelope JSON and plain text pass through.
 */
export function unwrapMcpContentEnvelope(text: string, maxDepth = 4): string {
  let current = text;
  for (let depth = 0; depth < maxDepth; depth++) {
    const trimmed = current.trim();
    if (!trimmed.startsWith("{")) break;
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch (error) {
      noteSuppressedError("mcp-content-envelope.unwrapMcpContentEnvelope", error, "probe");
      break;
    }
    if (!isMcpContentEnvelope(parsed)) break;
    const parts: string[] = [];
    for (const block of parsed.content) {
      if (block.type === "text" && typeof block.text === "string" && block.text.length > 0) {
        parts.push(block.text);
      }
    }
    if (parts.length === 0) break;
    const next = parts.join("\n");
    if (next === current) break;
    current = next;
  }
  return current;
}
