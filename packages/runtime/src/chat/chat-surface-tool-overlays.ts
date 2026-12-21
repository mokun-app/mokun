/**
 * Chat-surface tool description overlays — front-load chat constraints onto
 * shared tool schemas so the model does not invent non-conforming approaches
 * (workspace-root deliverables, python data crunching) before a guard fires.
 *
 * Applied only on the chat surface; code mode keeps the shared schemas.
 * Overlays are byte-stable for a given tool set (no per-turn mutation).
 */

import type { ProviderToolDefinition } from "../provider/openai-compatible-gateway.js";

// One rule, stated grant-neutrally so the schema bytes never depend on whether
// a folder is attached (KV: tool schemas are byte-stable): relative paths land
// in the chat's working folder when one is attached, otherwise under
// artifacts/. The write plane enforces the same rule (write-target.ts).
const DURABLE_TARGET_RULE =
  `durable files go into the chat's working folder when one is attached (relative paths resolve there), ` +
  `otherwise under \`artifacts/<short-name>/\`; an explicit \`artifacts/\` path always stays a Mokun artifact`;

/** An overlay sees the shared card and the tool names offered beside it. */
type ChatOverlay = (description: string, offered: ReadonlySet<string>) => string;

const CHAT_OVERLAYS: Record<string, ChatOverlay> = {
  workspace_create: (d) =>
    `${d} CHAT: ${DURABLE_TARGET_RULE}. Never invent chat-storage folders like \`mokun-chat/\` or \`design-demos/\` — ` +
    `off-scope creates are remapped automatically.`,
  workspace_append: (d) => `${d} CHAT: a relative path lands where workspace_create's would.`,
  run_analysis: (d) =>
    `${d} CHAT: with several attachments omit \`file\`/\`path\` to analyze all, or pass \`files\`; results return under \`files\`. ` +
    `Never crunch CSV/XLSX/JSON with shell one-liners (\`python -c\`, \`node -e\`) or \`__import__\`.`,
  shell_exec: (d) =>
    `${d} CHAT: shell is for builds/commands, not data analysis (use \`run_analysis\`) or file authoring (use the workspace/document tools). ` +
    `With a working folder attached the shell starts in it.`,
  download_file: (d) =>
    `${d} CHAT: if \`path\` is omitted, the file is saved under \`artifacts/assets/<basename>\` for images or \`uploads/<basename>\` otherwise.`,
  edit_document: (d, offered) =>
    offered.has("get_artifact_craft")
      ? `${d} Full signatures of every op: get_artifact_craft("edit_ops").`
      : d,
  extract_memory: (d, offered) =>
    offered.has("update_project_instructions")
      ? `${d} CHAT: standing project rules go to \`update_project_instructions\`.`
      : d,
  web_fetch: (d, offered) =>
    `${d} CHAT: without \`notes_path\` the excerpts go to \`.mokun/research/notes.md\`.` +
    (offered.has("workspace_read")
      ? " Before building a deliverable from fetched pages, workspace_read that file instead of refetching."
      : ""),
  shell_start: (d) =>
    `${d} CHAT: not for data analysis — use \`run_analysis\` (sandboxed Python) for CSV/XLSX/JSON.`
};

/** Append chat-mode constraints to shared tool descriptions. */
export function applyChatSurfaceToolOverlays(
  tools: readonly ProviderToolDefinition[]
): ProviderToolDefinition[] {
  const offered = new Set(tools.map((tool) => tool.function.name));
  return tools.map((tool) => {
    const name = tool.function.name;
    const overlay = CHAT_OVERLAYS[name];
    if (!overlay || !tool.function.description) return tool;
    const nextDescription = overlay(tool.function.description, offered);
    if (nextDescription === tool.function.description) return tool;
    return {
      ...tool,
      function: {
        ...tool.function,
        description: nextDescription
      }
    };
  });
}

/** Same overlays for ControllerTool-shaped descriptors (name + description). */
export function applyChatSurfaceControllerOverlays<
  T extends { name: string; description?: string }
>(tools: readonly T[]): T[] {
  const offered = new Set(tools.map((tool) => tool.name));
  return tools.map((tool) => {
    const overlay = CHAT_OVERLAYS[tool.name];
    if (!overlay || !tool.description) return tool;
    const next = overlay(tool.description, offered);
    if (next === tool.description) return tool;
    return { ...tool, description: next };
  });
}
