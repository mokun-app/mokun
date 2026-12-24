import { attachDualChannelTrailer, type DualChannelSource } from "../agent/airlock/dual-channel.js";
import { preserveMcpAppToolResult, type McpAppBinding } from "../contracts/mcp-app-meta.js";
import { validateToolArguments } from "../agent/airlock/schema-validator.js";
import { MCP_SERVER_DOWN_CODE } from "./mcp-server-health.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { appendToolVisionMarker, type ToolImageDeps } from "../tools/tool-result-vision.js";
import { saveMcpResultImages, type McpImageOutcome } from "./mcp-result-images.js";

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

export interface FormatMcpToolResultInput {
  content: McpContentBlock[];
  isError?: boolean;
  serverId?: string;
  toolName?: string;
  structuredContent?: unknown;
  outputSchema?: Record<string, unknown>;
  /**
   * The tool binds an MCP App view: the preserved result rides the GUI-only
   * channel (stripped before model history — model bytes are unchanged).
   */
  mcpApp?: McpAppBinding & { rawResult: unknown };
  /** Image blocks already saved by `saveMcpResultImages`; their lines replace the blocks. */
  images?: McpImageOutcome;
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
      noteSuppressedError("mcp-result.unwrapMcpContentEnvelope", error, "probe");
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

function formatContentBlocks(content: McpContentBlock[], images?: McpImageOutcome): string {
  const parts: string[] = [];

  for (const block of content) {
    const imageLine = images?.lines.get(block);
    if (imageLine !== undefined) {
      parts.push(imageLine);
      continue;
    }
    switch (block.type) {
      case "text":
        if (typeof block.text === "string" && block.text.length > 0) {
          parts.push(unwrapMcpContentEnvelope(block.text));
        }
        break;

      case "image": {
        const mimeType = typeof block.mimeType === "string" ? block.mimeType : "image/png";
        parts.push(`[Image received: ${mimeType}; it was not saved.]`);
        break;
      }

      case "resource": {
        const embedded =
          block.resource && typeof block.resource === "object"
            ? (block.resource as Record<string, unknown>)
            : block;
        const uri = typeof embedded.uri === "string" ? embedded.uri : "(unknown)";
        const text = typeof embedded.text === "string" ? embedded.text : "";
        const binary =
          typeof embedded.blob === "string"
            ? ` (${typeof embedded.mimeType === "string" ? embedded.mimeType : "binary"} content, not shown)`
            : "";
        parts.push(
          text
            ? `[Resource: ${uri}]\n${unwrapMcpContentEnvelope(text)}`
            : `[Resource: ${uri}]${binary}`
        );
        break;
      }

      case "resource_link": {
        const uri = typeof block.uri === "string" ? block.uri : "";
        const label = [block.title, block.name].find(
          (value): value is string => typeof value === "string" && value.trim().length > 0
        );
        parts.push(uri ? `[Resource link: ${label ? `${label.trim()} — ` : ""}${uri}]` : "");
        break;
      }

      default:
        parts.push(`[Tool returned content of type "${block.type}"]`);
        break;
    }
  }

  return unwrapMcpContentEnvelope(parts.filter(Boolean).join("\n") || "[no output]");
}

/**
 * The http(s) pages the result names as resources (`resource_link`, embedded
 * `resource`): spec-level source signal, carried to the citations plane
 * through the dual channel's `sources`.
 */
export function mcpResourceSources(content: McpContentBlock[]): DualChannelSource[] {
  const sources: DualChannelSource[] = [];
  for (const block of content) {
    const embedded = block.type === "resource" ? block.resource : undefined;
    const record = (embedded && typeof embedded === "object" ? embedded : block) as Record<
      string,
      unknown
    >;
    if (block.type !== "resource" && block.type !== "resource_link") continue;
    const uri = typeof record.uri === "string" ? record.uri.trim() : "";
    if (!/^https?:\/\//i.test(uri)) continue;
    const title = [block.title, record.title, block.name, record.name].find(
      (value): value is string => typeof value === "string" && value.trim().length > 0
    );
    sources.push({ url: uri, ...(title ? { title: title.trim() } : {}) });
  }
  return sources;
}

/** Dump-size cap for structuredContent JSON (not a context-window default). */
const STRUCTURED_JSON_MAX_CHARS = 24_000;

function attachMcpAppChannel(
  body: string,
  mcpApp: FormatMcpToolResultInput["mcpApp"],
  sources: DualChannelSource[]
): string {
  const result = mcpApp ? preserveMcpAppToolResult(mcpApp.rawResult) : null;
  if (!mcpApp || !result) return attachDualChannelTrailer(body, { sources });
  const { rawResult: _raw, ...binding } = mcpApp;
  return attachDualChannelTrailer(body, { sources, mcpApp: { ...binding, result } });
}

function attachStructuredOutput(
  body: string,
  structuredContent: unknown,
  outputSchema: Record<string, unknown> | undefined,
  mcpApp: FormatMcpToolResultInput["mcpApp"],
  sources: DualChannelSource[]
): string {
  if (structuredContent === undefined) return attachMcpAppChannel(body, mcpApp, sources);
  let json: string;
  try {
    json = JSON.stringify(structuredContent);
  } catch {
    return attachDualChannelTrailer(body, { sources });
  }
  if (!json || json === "undefined") return attachDualChannelTrailer(body, { sources });

  if (json.length > STRUCTURED_JSON_MAX_CHARS) {
    return `${body}\n\n[outputSchema observe] structuredContent omitted (${json.length} chars > ${STRUCTURED_JSON_MAX_CHARS}).`;
  }

  let nextBody = body === "[no output]" ? "structured output" : body;
  if (outputSchema) {
    const check = validateToolArguments(outputSchema, structuredContent);
    if (!check.valid && !check.unsupported) {
      const detail = check.errors
        .slice(0, 4)
        .map((error) => `${error.path} ${error.message}`)
        .join("; ");
      nextBody = `${nextBody}\n\n[outputSchema observe] structuredContent failed validation: ${detail}`;
    }
  }

  const appResult = mcpApp ? preserveMcpAppToolResult(mcpApp.rawResult) : null;
  return attachDualChannelTrailer(nextBody, {
    sources,
    modelAttachments: [{ mediaType: "application/json", text: json }],
    ...(mcpApp && appResult
      ? {
          mcpApp: {
            serverId: mcpApp.serverId,
            toolName: mcpApp.toolName,
            resourceUri: mcpApp.resourceUri,
            result: appResult
          }
        }
      : {})
  });
}

/**
 * Format an MCP tool result for the model. When `isError` is set, emit a
 * structured failure so `isToolError` / consecutive-failure guards agree.
 */
export function formatMcpToolResult(input: FormatMcpToolResultInput): string {
  const text = formatContentBlocks(input.content, input.images);
  const body =
    input.images && !input.isError ? appendToolVisionMarker(text, input.images.attachments) : text;
  if (input.isError) {
    const serverId = input.serverId ?? "unknown";
    const toolName = input.toolName ?? "tool";
    return JSON.stringify({
      success: false,
      error: body,
      mcpServerId: serverId,
      toolName,
      code: "mcp_tool_error"
    });
  }

  return attachStructuredOutput(
    body,
    input.structuredContent,
    input.outputSchema,
    input.mcpApp,
    mcpResourceSources(input.content)
  );
}

export async function formatMcpSdkCallResult(
  result: {
    content?: unknown;
    isError?: boolean | undefined;
    structuredContent?: unknown;
  },
  meta: {
    serverId: string;
    toolName: string;
    outputSchema?: Record<string, unknown>;
    /** The tool's `ui://` view — `result` is preserved for it (`mcp-app-meta.ts`). */
    uiResourceUri?: string;
    /** Where an image in the result goes and whether the model can look at it. */
    images?: ToolImageDeps;
  }
): Promise<string> {
  const content = Array.isArray(result.content) ? (result.content as McpContentBlock[]) : [];
  const images = await saveMcpResultImages(content, meta.images ?? {});
  return formatMcpToolResult({
    content,
    images,
    isError: result.isError === true,
    serverId: meta.serverId,
    toolName: meta.toolName,
    ...(meta.outputSchema ? { outputSchema: meta.outputSchema } : {}),
    ...(result.structuredContent !== undefined
      ? { structuredContent: result.structuredContent }
      : {}),
    ...(meta.uiResourceUri
      ? {
          mcpApp: {
            serverId: meta.serverId,
            toolName: meta.toolName,
            resourceUri: meta.uiResourceUri,
            rawResult: result
          }
        }
      : {})
  });
}

/** Structured error when the circuit breaker blocks a call. */
export function formatMcpCircuitOpenError(
  serverId: string,
  toolName: string,
  detail?: string
): string {
  return JSON.stringify({
    success: false,
    error:
      detail?.trim() ||
      `MCP server "${serverId}" is unavailable (circuit open). Do not retry mcp_${serverId}_* tools until the user reconnects it.`,
    mcpServerId: serverId,
    toolName,
    code: MCP_SERVER_DOWN_CODE
  });
}
