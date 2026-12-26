import { randomUUID } from "node:crypto";
import type { ProviderToolDefinition } from "../../../provider/openai-compatible-gateway.js";
import type { ToolRegistry } from "../../tool-registry.js";

export interface ToolRequestSnapshot {
  requestId: string;
  executableToolNames: ReadonlySet<string>;
  toolSpecs: ProviderToolDefinition[];
}

export function createToolRequestSnapshot(
  registry: ToolRegistry,
  toolSpecs: ProviderToolDefinition[] | undefined
): ToolRequestSnapshot {
  return {
    requestId: randomUUID(),
    executableToolNames: new Set(registry.all().map((tool) => tool.name)),
    toolSpecs: toolSpecs ? [...toolSpecs] : []
  };
}

export function isToolInSnapshot(
  snapshot: ToolRequestSnapshot | undefined,
  toolName: string
): boolean {
  if (!snapshot) return true;
  return snapshot.executableToolNames.has(toolName);
}
