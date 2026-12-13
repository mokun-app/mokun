import type { Client } from "@modelcontextprotocol/client";
import { noteSuppressedError } from "../utils/unknown-error.js";

/**
 * Read-side of the MCP protocol beyond tools: resources and prompts.
 *
 * These are pure functions over an SDK `Client` so the connection lifecycle
 * (which differs between stdio and http) stays in the transport wrappers while
 * the protocol surface lives in one testable place. The bridge turns each into
 * a synthetic `mcp_<server>_*` tool, which lets every downstream mechanism —
 * lazy loading, the server catalog, GUI labels, reranking — treat resources and
 * prompts exactly like tools without re-patching each of them.
 */

/** Does the connected server advertise a given capability? */
export function serverSupports(client: Client, capability: "resources" | "prompts"): boolean {
  const capabilities = client.getServerCapabilities();
  return Boolean(capabilities?.[capability]);
}

/**
 * List a server's resources and resource templates as human/agent-readable
 * text. Templates are best-effort: many servers expose resources without them.
 */
export async function listResourcesText(client: Client): Promise<string> {
  const lines: string[] = [];

  const { resources } = await client.listResources();
  if (resources.length === 0) {
    lines.push("No concrete resources exposed.");
  } else {
    lines.push("Resources:");
    for (const resource of resources) {
      const parts = [`- ${resource.uri}`];
      if (resource.name) parts.push(`(${resource.name})`);
      if (resource.mimeType) parts.push(`[${resource.mimeType}]`);
      if (resource.description) parts.push(`— ${resource.description}`);
      lines.push(parts.join(" "));
    }
  }

  try {
    const { resourceTemplates } = await client.listResourceTemplates();
    if (resourceTemplates.length > 0) {
      lines.push("", "Resource templates (fill in the placeholders, then read the URI):");
      for (const template of resourceTemplates) {
        const parts = [`- ${template.uriTemplate}`];
        if (template.name) parts.push(`(${template.name})`);
        if (template.description) parts.push(`— ${template.description}`);
        lines.push(parts.join(" "));
      }
    }
  } catch (error) {
    // resources/templates/list is optional; ignore unsupported servers.
    noteSuppressedError("mcp-resource-prompt.listResourcesText", error, "probe");
  }

  return lines.join("\n");
}

/** Read a single resource by URI and flatten its contents to text. */
export async function readResourceText(client: Client, uri: string): Promise<string> {
  const { contents } = await client.readResource({ uri });
  const parts: string[] = [];

  for (const content of contents) {
    const contentUri = typeof content.uri === "string" ? content.uri : uri;
    if ("text" in content && typeof content.text === "string") {
      parts.push(`[${contentUri}]\n${content.text}`);
    } else if ("blob" in content && typeof content.blob === "string") {
      const bytes = Math.round(content.blob.length * 0.75);
      const mime =
        typeof content.mimeType === "string" ? content.mimeType : "application/octet-stream";
      parts.push(
        `[${contentUri}] Binary resource (${mime}, ~${Math.round(bytes / 1024)} KB) — not inlined.`
      );
    } else {
      parts.push(`[${contentUri}] (empty)`);
    }
  }

  return parts.join("\n\n") || "[resource is empty]";
}

/** List a server's reusable prompt templates. */
export async function listPromptsText(client: Client): Promise<string> {
  const { prompts } = await client.listPrompts();
  if (prompts.length === 0) return "This server exposes no prompt templates.";

  const lines = ["Prompt templates:"];
  for (const prompt of prompts) {
    const parts = [`- ${prompt.name}`];
    if (prompt.description) parts.push(`— ${prompt.description}`);
    lines.push(parts.join(" "));
    for (const arg of prompt.arguments ?? []) {
      const req = arg.required ? " (required)" : "";
      const desc = arg.description ? `: ${arg.description}` : "";
      lines.push(`    • ${arg.name}${req}${desc}`);
    }
  }
  return lines.join("\n");
}

/** Render a prompt template with arguments into its resolved messages. */
export async function getPromptText(
  client: Client,
  name: string,
  args?: Record<string, string>
): Promise<string> {
  const result = await client.getPrompt({ name, ...(args ? { arguments: args } : {}) });
  const parts: string[] = [];
  if (result.description) parts.push(result.description, "");

  for (const message of result.messages) {
    const content = message.content;
    let rendered: string;
    if (content.type === "text" && typeof content.text === "string") {
      rendered = content.text;
    } else if (content.type === "resource") {
      const resource = content.resource as { uri?: string; text?: string };
      rendered =
        typeof resource?.text === "string"
          ? `[resource ${resource.uri ?? ""}]\n${resource.text}`
          : `[resource ${resource?.uri ?? "(unknown)"}]`;
    } else {
      rendered = `[${content.type} content]`;
    }
    parts.push(`${message.role}: ${rendered}`);
  }

  return parts.join("\n\n") || "[prompt produced no messages]";
}
