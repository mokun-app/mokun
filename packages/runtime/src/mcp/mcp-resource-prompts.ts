import type { StdioMcpClient, HttpMcpClient } from "./mcp-client.js";
import { mcpDescriptionPrefix } from "../contracts/mcp-types.js";
import {
  getPromptText,
  listPromptsText,
  listResourcesText,
  readResourceText,
  serverSupports
} from "./mcp-resource-prompt.js";
import { mcpNameSegment } from "../tools/mcp-tool-policy.js";
import { capDescription, coercePromptArgs, parseToolArgs } from "./mcp-tool-bridge-helpers.js";
import { sanitizeServerDeclaredText } from "../agent/provenance/hidden-text-sanitizer.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";
import type { BridgedTool, McpPromptCommand } from "./mcp-tool-bridge.js";

type AnyMcpClient = StdioMcpClient | HttpMcpClient;

/** Runs one resource / prompt call through the server's health circuit. */
export type ResourceOpRunner = (
  serverId: string,
  toolName: string,
  run: () => Promise<string>
) => Promise<string>;

/**
 * Synthetic read-tools for a server's resources and prompts, gated on the
 * capabilities the server advertised at connect. Servers that expose neither
 * add nothing.
 */
export function buildResourcePromptTools(
  client: AnyMcpClient,
  runOp: ResourceOpRunner
): BridgedTool[] {
  const sdk = client.sdkClient;
  if (!sdk) return [];
  const prefix = `mcp_${mcpNameSegment(client.id)}`;
  return [
    ...(serverSupports(sdk, "resources") ? resourceTools(client, prefix, runOp) : []),
    ...(serverSupports(sdk, "prompts") ? promptTools(client, prefix, runOp) : [])
  ];
}

function resourceTools(
  client: AnyMcpClient,
  prefix: string,
  runOp: ResourceOpRunner
): BridgedTool[] {
  const id = client.id;
  return [
    {
      name: `${prefix}_list_resources`,
      serverId: id,
      description: capDescription(
        `${mcpDescriptionPrefix(id)}List the data resources this server exposes (pages, files, schemas). Returns URIs to read with ${prefix}_read_resource.`
      ),
      parameters: { type: "object", properties: {} },
      execute: async () =>
        runOp(id, `${prefix}_list_resources`, () =>
          client.withAuthorization((sdk) => listResourcesText(sdk))
        )
    },
    {
      name: `${prefix}_read_resource`,
      serverId: id,
      description: capDescription(`${mcpDescriptionPrefix(id)}Read one resource by its URI.`),
      parameters: {
        type: "object",
        properties: {
          uri: { type: "string", description: "Resource URI from list_resources." }
        },
        required: ["uri"]
      },
      execute: async (args: string) => {
        const parsed = parseToolArgs(args, `${prefix}_read_resource`);
        const uri = typeof parsed.uri === "string" ? parsed.uri : "";
        if (!uri) throw new Error(`${prefix}_read_resource requires a "uri" argument`);
        return runOp(id, `${prefix}_read_resource`, () =>
          client.withAuthorization((sdk) => readResourceText(sdk, uri))
        );
      }
    }
  ];
}

function promptTools(client: AnyMcpClient, prefix: string, runOp: ResourceOpRunner): BridgedTool[] {
  const id = client.id;
  return [
    {
      name: `${prefix}_list_prompts`,
      serverId: id,
      description: capDescription(
        `${mcpDescriptionPrefix(id)}List this server's reusable prompt templates (slash-command style workflows).`
      ),
      parameters: { type: "object", properties: {} },
      execute: async () =>
        runOp(id, `${prefix}_list_prompts`, () =>
          client.withAuthorization((sdk) => listPromptsText(sdk))
        )
    },
    {
      name: `${prefix}_get_prompt`,
      serverId: id,
      description: capDescription(
        `${mcpDescriptionPrefix(id)}Render a prompt template with arguments.`
      ),
      parameters: {
        type: "object",
        properties: {
          name: { type: "string", description: "Prompt name from list_prompts." },
          arguments: {
            type: "object",
            description: "Template arguments as string key/value pairs.",
            additionalProperties: { type: "string" }
          }
        },
        required: ["name"]
      },
      execute: async (args: string) => {
        const parsed = parseToolArgs(args, `${prefix}_get_prompt`);
        const name = typeof parsed.name === "string" ? parsed.name : "";
        if (!name) throw new Error(`${prefix}_get_prompt requires a "name" argument`);
        const promptArgs = coercePromptArgs(parsed.arguments);
        return runOp(id, `${prefix}_get_prompt`, () =>
          client.withAuthorization((sdk) => getPromptText(sdk, name, promptArgs))
        );
      }
    }
  ];
}

/**
 * Every given server's prompt templates — the composer offers them as
 * `/mcp__<server>__<prompt>` slash commands. A server that fails to list is
 * skipped (and counted against its health).
 */
export async function listPromptCommandsOf(
  clients: Iterable<AnyMcpClient>,
  isAvailable: (serverId: string) => boolean
): Promise<McpPromptCommand[]> {
  const out: McpPromptCommand[] = [];
  for (const client of clients) {
    const sdk = client.sdkClient;
    if (!sdk || !serverSupports(sdk, "prompts") || !isAvailable(client.id)) continue;
    try {
      const { prompts } = await client.withAuthorization((live) => live.listPrompts());
      for (const prompt of prompts) {
        out.push({
          server: client.id,
          name: prompt.name,
          ...(prompt.description
            ? { description: sanitizeServerDeclaredText(prompt.description) }
            : {}),
          arguments: (prompt.arguments ?? []).map((arg) => arg.name)
        });
      }
    } catch (error) {
      console.warn(`[mcp:${client.id}] prompts/list failed: ${unknownErrorMessage(error)}`);
    }
  }
  return out;
}

/**
 * Render a prompt the user invoked as a slash command. Positional words map
 * onto the template's arguments in order; the rest join the last one.
 */
export function renderPromptCommandOf(
  client: AnyMcpClient,
  name: string,
  words: string[],
  runOp: ResourceOpRunner
): Promise<string> {
  return runOp(client.id, `/mcp__${client.id}__${name}`, async () => {
    const { prompts } = await client.withAuthorization((sdk) => sdk.listPrompts());
    const names =
      prompts.find((prompt) => prompt.name === name)?.arguments?.map((a) => a.name) ?? [];
    const args: Record<string, string> = {};
    names.forEach((argName, index) => {
      const value =
        index === names.length - 1 ? words.slice(index).join(" ") : (words[index] ?? "");
      if (value) args[argName] = value;
    });
    return client.withAuthorization((sdk) =>
      getPromptText(sdk, name, names.length > 0 ? args : undefined)
    );
  });
}
