/**
 * A write call's arguments as its handler will read them: the airlock's own
 * repair and naming of the model's JSON, then the canonical path shapes. The
 * per-call guards see the model's raw call, so a check of what gets written
 * reads through here.
 */

import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import { BUILTIN_TOOLS } from "../../tools/agent-tools.js";
import { normalizeSemanticToolArguments } from "../airlock/semantic-normalizer.js";
import { normalizeWireArguments } from "../airlock/wire-normalizer.js";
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

export function executedWriteArguments(call: ProviderToolCall): Record<string, unknown> {
  const toolName = call.function.name;
  const wire = normalizeWireArguments(call.function.arguments, parametersOf(toolName));
  if (!wire) return parseNormalizedToolArguments(call.function.arguments, { toolName });
  const { value } = normalizeSemanticToolArguments(toolName, wire.value);
  return parseNormalizedToolArguments(JSON.stringify(value), { toolName });
}
