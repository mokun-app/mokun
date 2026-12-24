import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import { extractPermissionFacts } from "../../permissions/permission-rules.js";
import type { PermissionPolicyEngine } from "../../permissions/policy-engine.js";
import { parseNormalizedToolArguments } from "../../tools/tool-arg-normalize.js";
import { asRecord } from "../../utils/unknown-record.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { withholdListedBlocks } from "../provenance/listed-file-blocks.js";

/**
 * A search or listing runs when a deny or ask path rule lies below its scope, and what
 * it reports under that path never reaches the model: the one place where a `Read`
 * rule judges a result instead of a declared path. A JSON result carries the count in
 * a `withheld` field; any other result gets a trailing line.
 */
export function withholdDeniedListing(
  engine: PermissionPolicyEngine,
  toolCall: ProviderToolCall,
  workspaceRoot: string | undefined,
  result: string
): string {
  const toolName = toolCall.function.name;
  const args = parseNormalizedToolArguments(toolCall.function.arguments ?? "", { toolName });
  const facts = extractPermissionFacts(toolName, args);
  if (!facts.listsResults || workspaceRoot === undefined) return result;
  const action = { risk: "low", tool: toolName, facts, workspaceRoot } as const;
  let content = result;
  const notes: string[] = [];
  const withheld: { count: number; reason: string }[] = [];
  for (const [decision, reason] of [
    ["deny", "under denied paths"],
    ["ask", "under paths that need your OK; read them directly to be asked"]
  ] as const) {
    const predicate = engine.deniedListing(action, decision);
    if (!predicate) continue;
    const kept = withholdListedBlocks(content, predicate);
    if (kept.withheld === 0) continue;
    content = kept.content;
    withheld.push({ count: kept.withheld, reason });
    notes.push(`[permission] ${kept.withheld} results ${reason} were withheld`);
  }
  if (withheld.length === 0) return result;
  const json = jsonObject(content);
  if (json)
    return JSON.stringify({ ...json, withheld }, null, content.includes("\n  ") ? 2 : undefined);
  return `${content}\n${notes.join("\n")}`;
}

function jsonObject(text: string): Record<string, unknown> | undefined {
  if (!text.trimStart().startsWith("{")) return undefined;
  try {
    return asRecord(JSON.parse(text));
  } catch (error) {
    noteSuppressedError("permission-result-filter.json", error, "probe");
    return undefined;
  }
}
