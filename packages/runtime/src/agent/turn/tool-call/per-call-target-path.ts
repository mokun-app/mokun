import type { ProviderToolCall } from "../../../provider/openai-compatible-gateway.js";
import { toolCallWritesFiles } from "../../../tools/tool-effects.js";
import { parseToolPath } from "./tool-call-parsing.js";

/** The single path a per-call guard judges a call by: a writer's first declared write subject. */
export function perCallTargetPath(call: ProviderToolCall): string | undefined {
  // A call writes where its own arguments say: a skill file copy to `to`, not `path`.
  const writes = toolCallWritesFiles(call.function.name, call.function.arguments);
  return parseToolPath(call.function.arguments, writes ? call.function.name : "");
}
