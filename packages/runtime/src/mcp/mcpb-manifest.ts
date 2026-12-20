/**
 * The `manifest.json` of an MCP Bundle (`.mcpb`, also spelled `.dxt`): the fields
 * an installer needs — what to launch (`server`), what to ask the user
 * (`user_config`) and where it runs (`compatibility.platforms`). Everything
 * else (icons, screenshots, localization, prompts) is store metadata the
 * installer does not act on. Spec: modelcontextprotocol/mcpb `MANIFEST.md`.
 */

import { isRecord } from "../utils/unknown-record.js";

export type McpbServerType = "node" | "python" | "binary" | "uv";
export type McpbUserConfigType = "string" | "number" | "boolean" | "directory" | "file";
export type McpbConfigValue = string | number | boolean | string[];

export interface McpbUserConfigField {
  key: string;
  type: McpbUserConfigType;
  title: string;
  description?: string;
  required: boolean;
  /** Masked input; the value still lands in the server's env like any typed secret. */
  sensitive: boolean;
  /** Several directories / files, each its own argument when used as a whole arg. */
  multiple: boolean;
  /** May hold `${HOME}`-style variables (`resolveMcpbDefault`). */
  default?: McpbConfigValue;
  min?: number;
  max?: number;
}

export interface McpbLaunchSpec {
  command?: string;
  args?: string[];
  env?: Record<string, string>;
}

export interface McpbManifest {
  name: string;
  displayName: string;
  version: string;
  description: string;
  author?: string;
  serverType: McpbServerType;
  entryPoint: string;
  /** Absent only for `uv`, whose launch the host owns. */
  mcpConfig?: McpbLaunchSpec & { platformOverrides: Record<string, McpbLaunchSpec> };
  userConfig: McpbUserConfigField[];
  /** `process.platform` names; absent = every platform. */
  platforms?: string[];
  tools: Array<{ name: string; description?: string }>;
}

const SERVER_TYPES: readonly McpbServerType[] = ["node", "python", "binary", "uv"];
const CONFIG_TYPES: readonly McpbUserConfigType[] = [
  "string",
  "number",
  "boolean",
  "directory",
  "file"
];

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function strings(value: unknown): string[] | undefined {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === "string")
    : undefined;
}

function stringMap(value: unknown): Record<string, string> | undefined {
  if (!isRecord(value)) return undefined;
  const out: Record<string, string> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry === "string") out[key] = entry;
  }
  return out;
}

function launchSpec(value: unknown): McpbLaunchSpec {
  if (!isRecord(value)) return {};
  const command = text(value.command);
  const args = strings(value.args);
  const env = stringMap(value.env);
  return { ...(command ? { command } : {}), ...(args ? { args } : {}), ...(env ? { env } : {}) };
}

function defaultValue(value: unknown): McpbConfigValue | undefined {
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return value;
  }
  return strings(value);
}

function userConfigField(key: string, value: unknown): McpbUserConfigField | undefined {
  if (!isRecord(value)) return undefined;
  const type = CONFIG_TYPES.find((candidate) => candidate === value.type) ?? "string";
  const fallback = defaultValue(value.default);
  const description = text(value.description);
  return {
    key,
    type,
    title: text(value.title) ?? key,
    ...(description ? { description } : {}),
    required: value.required === true,
    sensitive: value.sensitive === true,
    multiple: value.multiple === true,
    ...(fallback !== undefined ? { default: fallback } : {}),
    ...(typeof value.min === "number" ? { min: value.min } : {}),
    ...(typeof value.max === "number" ? { max: value.max } : {})
  };
}

function manifestTools(value: unknown): McpbManifest["tools"] {
  const tools: McpbManifest["tools"] = [];
  for (const tool of Array.isArray(value) ? value.filter(isRecord) : []) {
    const name = text(tool.name);
    const description = text(tool.description);
    if (name) tools.push(description ? { name, description } : { name });
  }
  return tools;
}

function authorName(value: unknown): string | undefined {
  return isRecord(value) ? text(value.name) : text(value);
}

/** A parsed manifest, or an `Error` naming the first field that makes it unusable. */
export function parseMcpbManifest(value: unknown): McpbManifest {
  if (!isRecord(value)) throw new Error("manifest.json is not a JSON object.");
  const name = text(value.name);
  if (!name) throw new Error("manifest.json has no name.");
  const server = isRecord(value.server) ? value.server : undefined;
  const serverType = SERVER_TYPES.find((candidate) => candidate === server?.type);
  if (!server || !serverType) {
    throw new Error("manifest.json names no server type (node, python, binary or uv).");
  }
  const entryPoint = text(server.entry_point);
  if (!entryPoint) throw new Error("manifest.json names no server entry_point.");
  const rawConfig = isRecord(server.mcp_config) ? server.mcp_config : undefined;
  if (!rawConfig && serverType !== "uv") throw new Error("manifest.json has no server mcp_config.");
  const overrides = isRecord(rawConfig?.platform_overrides) ? rawConfig.platform_overrides : {};
  const compatibility = isRecord(value.compatibility) ? value.compatibility : {};
  const platforms = strings(compatibility.platforms);
  const author = authorName(value.author);
  return {
    name,
    displayName: text(value.display_name) ?? name,
    version: text(value.version) ?? "0.0.0",
    description: text(value.description) ?? "",
    ...(author ? { author } : {}),
    serverType,
    entryPoint,
    ...(rawConfig
      ? {
          mcpConfig: {
            ...launchSpec(rawConfig),
            platformOverrides: Object.fromEntries(
              Object.entries(overrides).map(([platform, spec]) => [platform, launchSpec(spec)])
            )
          }
        }
      : {}),
    userConfig: Object.entries(isRecord(value.user_config) ? value.user_config : {})
      .map(([key, field]) => userConfigField(key, field))
      .filter((field): field is McpbUserConfigField => field !== undefined),
    ...(platforms && platforms.length > 0 ? { platforms } : {}),
    tools: manifestTools(value.tools)
  };
}
