import type { ProviderToolCall } from "../../../provider/openai-compatible-gateway.js";
import { toolCallWritesFiles } from "../../../tools/tool-effects.js";
import type { PerCallLoopRules } from "./per-call-guard-types.js";
import { parseToolPath } from "./tool-call-parsing.js";

/** The single path a per-call guard judges the call by (`PerCallLoopRules.targetPathFrom`). */
export function perCallTargetPath(
  call: ProviderToolCall,
  rules: PerCallLoopRules
): string | undefined {
  // A call writes where its own arguments say: a skill file copy to `to`, not `path`.
  const byWriteSubjects =
    rules.targetPathFrom === "write_subjects" &&
    toolCallWritesFiles(call.function.name, call.function.arguments);
  return parseToolPath(call.function.arguments, byWriteSubjects ? call.function.name : "");
}
