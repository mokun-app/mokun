/**
 * Which in-band dialect a model speaks natively.
 *
 * Family detection is NOT re-derived here — `detectOpenModelFamily` is the one
 * family classifier in the runtime and this module only maps its result onto a
 * dialect. A second detector would be exactly the accretion AGENTS.md warns
 * about: two tables that drift apart on the next model release.
 */

import { detectOpenModelFamily } from "../../models/open-model-family-policy.js";
import type { CallBlock, Dialect, DialectDefinition } from "./dialect-types.js";
import { glmDialect } from "./dialects/glm.js";
import { hermesDialect } from "./dialects/hermes.js";
import { qwenXmlDialect } from "./dialects/qwen-xml.js";
import { xmlDialect } from "./dialects/xml.js";

export const FALLBACK_DIALECT: Dialect = "xml";

const DEFINITIONS: Record<Dialect, DialectDefinition> = {
  hermes: hermesDialect,
  glm: glmDialect,
  xml: xmlDialect,
  qwen_xml: qwenXmlDialect
};

export function getDialectDefinition(dialect: Dialect): DialectDefinition {
  return DEFINITIONS[dialect];
}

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

/**
 * The dialect a model was trained on: the served template's syntax when the
 * server exposes it, else the family's.
 *
 * gpt-oss maps to `xml` on purpose: its native format is Harmony, whose control
 * tokens cannot ride as assistant *content* because local chat templates wrap
 * content inside the Harmony envelope they build themselves — the tokens would
 * nest and corrupt the turn.
 */
export function preferredDialect(modelId: string, templateDialect?: Dialect): Dialect {
  if (templateDialect) return templateDialect;
  switch (detectOpenModelFamily(modelId)) {
    // `<tool_call>NAME<arg_key>…` — GLM, and Ling / Hy trained on the same shape.
    case "glm":
    case "ling":
    case "hy":
      return "glm";
    // `<tool_call><function=…><parameter=…>` — Qwen3.5/3.6, Qwen4 and the
    // Qwen3-Coder XML trainees.
    case "qwen4":
    case "qwen36":
    case "nemotron":
    case "mimo":
    case "step":
      return "qwen_xml";
    // `<tool_call>{json}` — Qwen3 (2507), Hermes and the JSON-envelope families.
    // Inkling writes `{"name":…,"args":{…}}` behind control tokens: taught XML,
    // it fused its own JSON opening with an `</invoke>` close.
    case "qwen3":
    case "mistral2026":
    case "granite":
    case "hermes":
    case "seed-oss":
    case "inkling":
      return "hermes";
    // Control-token or bespoke formats (Harmony, DSML, Kimi sections, Gemma 4,
    // MiniMax, Llama) cannot ride as content; XML collides with none.
    case "gpt-oss":
    case "gemma4":
    case "deepseek":
    case "kimi":
    case "minimax":
    case "llama":
    case "generic":
      return FALLBACK_DIALECT;
  }
}

/** Every result-opening token across all dialects — for the fabrication guard. */
export function allResultOpenTokens(): string[] {
  return Object.values(DEFINITIONS).flatMap((definition) => [...definition.resultOpenTokens]);
}

/** Every whole-call shape across all dialects. */
export function allCallBlocks(): CallBlock[] {
  return Object.values(DEFINITIONS).flatMap((definition) => [...definition.callMarkup.blocks]);
}

/** Every call delimiter across all dialects — for the airlock's leaked-markup check. */
export function allCallMarkup(): { closers: string[]; openers: RegExp[] } {
  const definitions = Object.values(DEFINITIONS);
  return {
    closers: [...new Set(definitions.flatMap((definition) => [...definition.callMarkup.closers]))],
    openers: definitions.flatMap((definition) => [...definition.callMarkup.openers])
  };
}
