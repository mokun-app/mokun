/**
 * Intent tracing — a one-line `i` field injected as the FIRST property of every
 * tool schema.
 *
 * Under grammar-constrained decoding (llama.cpp `--jinja`, vLLM/SGLang
 * XGrammar, LM Studio) the property order in the schema *is* the generation
 * order: the model emits `i` before it can emit any argument. That buys a
 * one-sentence plan at the exact moment the arguments are being chosen —
 * measurably better than a plan written before the tool was picked, and it
 * survives on models whose thinking channel is disabled or stripped by the
 * template.
 *
 * The field is a *transport* concern, not a tool concern: handlers must never
 * see it. `stripIntentField` runs in the airlock's wire normalization so no
 * schema validator has to know about it and no handler can accidentally
 * consume it as an argument.
 */

import type { ProviderToolDefinition } from "../provider/openai-compatible-gateway.js";

export const INTENT_FIELD = "i";

export const INTENT_DESCRIPTION =
  "One short sentence: what you are doing with this call and why. Write it first, before the arguments.";

/** Stable prompt guidance for the optional transport-only intent field. */
export const INTENT_FIELD_GUIDANCE = `For the optional \`${INTENT_FIELD}\` field on a tool call: ${INTENT_DESCRIPTION}`;

/** Tools whose call is self-evident — an intent line would be pure overhead. */
const INTENT_EXEMPT_TOOLS = new Set(["final_answer", "update_todo_list"]);

function injectIntoSchema(
  schema: Record<string, unknown>,
  describe: boolean
): Record<string, unknown> {
  const properties =
    schema.properties && typeof schema.properties === "object" && !Array.isArray(schema.properties)
      ? (schema.properties as Record<string, unknown>)
      : {};
  if (INTENT_FIELD in properties) {
    // Already present — only the position matters, and it is already correct
    // unless something re-ordered the object.
    if (Object.keys(properties)[0] === INTENT_FIELD) return schema;
    const { [INTENT_FIELD]: existing, ...rest } = properties;
    return { ...schema, properties: { [INTENT_FIELD]: existing, ...rest } };
  }
  return {
    ...schema,
    type: schema.type ?? "object",
    properties: {
      [INTENT_FIELD]: describe
        ? { type: "string", description: INTENT_DESCRIPTION }
        : { type: "string" },
      ...properties
    }
  };
}

/**
 * Add `i` to every non-exempt tool spec.
 *
 * `i` is intentionally NOT added to `required`: a model that omits it should
 * still make a valid call. Forcing it converts a missing plan into a failed
 * tool call, which is a strictly worse trade for the fragile models this
 * exists to help.
 *
 * `describeIntent` is opt-in for legacy callers. The normal frozen wire path
 * keeps only the field shape; {@link INTENT_FIELD_GUIDANCE} lives once in the
 * stable tool-use prompt so the hint does not ride on every schema.
 */
export function injectIntentField(
  specs: readonly ProviderToolDefinition[],
  describeIntent = false
): ProviderToolDefinition[] {
  return specs.map((spec) => {
    if (INTENT_EXEMPT_TOOLS.has(spec.function.name)) return spec;
    const parameters =
      spec.function.parameters && typeof spec.function.parameters === "object"
        ? spec.function.parameters
        : { type: "object", properties: {} };
    return {
      ...spec,
      function: { ...spec.function, parameters: injectIntoSchema(parameters, describeIntent) }
    };
  });
}

/** Remove `i` before a handler or a schema validator ever sees the arguments. */
export function stripIntentField(args: Record<string, unknown>): {
  args: Record<string, unknown>;
  intent: string | undefined;
} {
  if (!(INTENT_FIELD in args)) return { args, intent: undefined };
  const { [INTENT_FIELD]: raw, ...rest } = args;
  const intent = typeof raw === "string" && raw.trim() ? raw.trim() : undefined;
  return { args: rest, intent: intent ? intent : undefined };
}
