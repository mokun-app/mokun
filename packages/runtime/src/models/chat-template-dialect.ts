import type { Dialect } from "../contracts/model-dialect.js";

/**
 * The call syntax a chat template teaches, read from the template text itself
 * (llama.cpp `/props`, Ollama `/api/show`). Server evidence beats the family
 * table: it is exact for the loaded weights, also for families the table does
 * not know. Undefined when the template teaches none of the content-safe
 * shapes (Harmony, DSML, bespoke control tokens) — the family table decides.
 */
export function dialectFromChatTemplate(template: string | undefined): Dialect | undefined {
  if (!template) return undefined;
  if (template.includes("<function=") && template.includes("<parameter=")) return "qwen_xml";
  if (template.includes("<arg_key>")) return "glm";
  if (template.includes("<tool_call>")) return "hermes";
  return undefined;
}
