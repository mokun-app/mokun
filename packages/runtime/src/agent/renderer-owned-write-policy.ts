/**
 * Renderer-owned files: content written only by the tool that renders them.
 *
 * No deliverable intent is read here: the model picks the deliverable from
 * the user's words in any language.
 */
import type { ProviderToolCall } from "../provider/openai-compatible-gateway.js";
import { parseNormalizedToolArguments } from "../tools/tool-arg-normalize.js";
import { extractWritePathsFromArgs, TOOL_EFFECTS } from "../tools/tool-effects.js";
import type { PolicyRefusal } from "./steering-render.js";
import { OFFICE_CONTAINER_RE } from "../tools/workspace-write/structure-file-kinds.js";

/**
 * Files a renderer owns — written only by the tool that renders them. An
 * Office file is binary OOXML regenerated from its `.mokun/specs/*.office.json`
 * sidecar (older files: a `<file>.spec.json` neighbour); a
 * whiteboard's `.mokun/specs/*.whiteboard.json` is the board the canvas and
 * the tool edit. A generic file write corrupts the one or desyncs the other
 * (the live eval caught `workspace_replace` on a board spec: "done", nothing
 * changed). Deleting or moving such a file stays allowed — only CONTENT writes
 * (the `author` / `edit` write profiles) are refused.
 */
const RENDERER_OWNERS: Array<{ pattern: RegExp; tool: string; how: string }> = [
  {
    pattern: /(?:^|\/)\.mokun\/specs\/[^/]+\.whiteboard\.json$/i,
    tool: "create_whiteboard_artifact",
    how: "ops on the ids read_artifact lists"
  },
  {
    pattern: /\.docx(?:\.office\.json|\.spec\.json)?$/i,
    tool: "create_document",
    how: 'mode "patch" on the inventory read_artifact lists'
  },
  {
    pattern: /\.xlsx(?:\.office\.json|\.spec\.json)?$/i,
    tool: "create_spreadsheet",
    how: 'mode "patch" on the inventory read_artifact lists'
  },
  {
    pattern: /\.pptx(?:\.office\.json|\.spec\.json)?$/i,
    tool: "create_presentation",
    how: 'mode "patch" on the inventory read_artifact lists'
  }
];

/** Whether the tool is the one that renders a spec-owned file (board, deck, Word, Excel). */
export function isRendererOwnerTool(toolName: string): boolean {
  return RENDERER_OWNERS.some((owner) => owner.tool === toolName.toLowerCase());
}

export function rendererOwnerOf(filePath: string): { tool: string; how: string } | undefined {
  const normalized = filePath.replace(/\\/g, "/");
  return RENDERER_OWNERS.find((owner) => owner.pattern.test(normalized));
}

function rendererOwnedWriteRefusal(
  toolName: string,
  filePath: string,
  owner: { tool: string; how: string },
  offered: boolean
): PolicyRefusal {
  const code = "renderer_owned_write";
  if (offered) {
    return {
      code,
      body:
        `${toolName} cannot write ${filePath}: ${owner.tool} renders that file from its spec, so a text edit corrupts or desyncs it. ` +
        `Change it with ${owner.tool} — ${owner.how}.`
    };
  }
  const why = OFFICE_CONTAINER_RE.test(filePath)
    ? "it is a binary OOXML container, so a text write would corrupt it"
    : "it is generated from a spec, so a text write would desync it";
  return {
    code,
    body: `${toolName} cannot write ${filePath}: ${why}. Leave it unchanged and tell the user.`
  };
}

/** The refusal for a content write by a generic file tool onto a renderer-owned file, if this call is one. */
export function rendererOwnedWriteRefusalForCall(
  tc: ProviderToolCall,
  offered: ReadonlySet<string>
): { refusal: PolicyRefusal; filePath: string } | undefined {
  const profile = TOOL_EFFECTS[tc.function.name]?.targetProfile;
  if (profile !== "author" && profile !== "edit") return undefined;
  const args = parseNormalizedToolArguments(tc.function.arguments, { toolName: tc.function.name });
  for (const filePath of extractWritePathsFromArgs(tc.function.name, args)) {
    const owner = rendererOwnerOf(filePath);
    if (!owner) continue;
    return {
      filePath,
      refusal: rendererOwnedWriteRefusal(tc.function.name, filePath, owner, offered.has(owner.tool))
    };
  }
  return undefined;
}

/** Content writes by generic file tools onto renderer-owned files — refused, naming the tool that edits them. */
export function applyRendererOwnedWritePreGuard(input: {
  regularCalls: ProviderToolCall[];
  offeredToolNames?: readonly string[] | undefined;
  guard: (
    toolCall: ProviderToolCall,
    refusal: PolicyRefusal,
    meta: { guardId: string; subject: string }
  ) => boolean;
}): { regularCalls: ProviderToolCall[]; blockedCount: number } {
  const offered = new Set(input.offeredToolNames ?? []);
  const blockedIds = new Set<string>();
  for (const tc of input.regularCalls) {
    const owned = rendererOwnedWriteRefusalForCall(tc, offered);
    if (
      owned &&
      input.guard(tc, owned.refusal, { guardId: "renderer_owned_write", subject: owned.filePath })
    )
      blockedIds.add(tc.id);
  }
  return {
    regularCalls: input.regularCalls.filter((tc) => !blockedIds.has(tc.id)),
    blockedCount: blockedIds.size
  };
}
