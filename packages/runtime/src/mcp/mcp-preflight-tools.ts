/** Tool listing shared by the remote and the stdio "Test connection". */

import type { createMcpClient } from "./mcp-capabilities.js";

export interface McpProbeTool {
  name: string;
  readOnlyHint?: boolean;
  destructiveHint?: boolean;
  openWorldHint?: boolean;
}

const MAX_TOOLS = 100; // @provenance cap
const MAX_TOOL_PAGES = 3; // @provenance cap

export function capabilityNames(capabilities: object | undefined): string[] {
  return capabilities ? Object.keys(capabilities).sort() : [];
}

export interface McpProbeTools {
  count: number;
  truncated: boolean;
  items: McpProbeTool[];
}

export async function listProbeTools(
  client: ReturnType<typeof createMcpClient>,
  signal: AbortSignal
): Promise<McpProbeTools | { error: unknown }> {
  const items: McpProbeTool[] = [];
  let truncated = false;
  try {
    let cursor: string | undefined;
    for (let page = 0; page < MAX_TOOL_PAGES; page += 1) {
      const result = await client.listTools(cursor ? { cursor } : undefined, { signal });
      for (const tool of result.tools) {
        if (items.length >= MAX_TOOLS) {
          truncated = true;
          break;
        }
        const notes = tool.annotations;
        items.push({
          name: tool.name,
          ...(typeof notes?.readOnlyHint === "boolean" ? { readOnlyHint: notes.readOnlyHint } : {}),
          ...(typeof notes?.destructiveHint === "boolean"
            ? { destructiveHint: notes.destructiveHint }
            : {}),
          ...(typeof notes?.openWorldHint === "boolean"
            ? { openWorldHint: notes.openWorldHint }
            : {})
        });
      }
      cursor = result.nextCursor;
      if (!cursor || truncated) break;
    }
    if (cursor) truncated = true;
  } catch (error) {
    return { error };
  }
  return { count: items.length, truncated, items };
}
