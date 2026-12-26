/**
 * A write call's arguments as its handler will read them: what the airlock
 * would execute, in canonical path shapes. The
 * per-call guards see the model's raw call, so a check of what gets written
 * reads through here.
 */

import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import { BUILTIN_TOOLS } from "../../tools/agent-tools.js";
import { prepareToolCallThroughAirlock } from "../airlock/tool-airlock.js";
import { parseNormalizedToolArguments } from "../dialect/tool-arg-normalize.js";

let schemas: ReadonlyMap<string, Record<string, unknown>> | undefined;

function parametersOf(toolName: string): Record<string, unknown> | undefined {
  schemas ??= new Map(
    BUILTIN_TOOLS.map((tool) => [
      tool.function.name,
      tool.function.parameters as Record<string, unknown>
    ])
  );
  return schemas.get(toolName);
}

/**
 * The model's normalization profile is not known here, so the airlock's default
 * applies; a stricter profile refuses spellings this reads, never fewer.
 */
export function executedWriteArguments(call: ProviderToolCall): Record<string, unknown> {
  const toolName = call.function.name;
  const { input } = prepareToolCallThroughAirlock(call, parametersOf(toolName), "enforce");
  const executed = input.canonicalArguments ?? call.function.arguments;
  return parseNormalizedToolArguments(executed, { toolName });
}
