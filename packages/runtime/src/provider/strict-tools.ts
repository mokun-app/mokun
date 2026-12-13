/**
 * Server-side tool-argument grammar enforcement.
 *
 * Modern local serving stacks constrain native tool-call arguments with a
 * grammar compiled from the tool's JSON schema (llama.cpp --jinja grammar
 * sampling, vLLM/SGLang via XGrammar, LM Studio per-model tool grammars).
 * The tighter the schema, the tighter the grammar — and the biggest practical
 * hole in typical tool schemas is missing `additionalProperties: false`,
 * which lets a small model emit hallucinated argument keys that parse fine
 * and fail downstream.
 *
 * This module is the single wire-schema plane for that class:
 *  - drop `maxItems` / `maxLength` (and huge mins) that llama.cpp cannot
 *    compile — a single `{0,9999}` in the combined GBNF 400s the *whole*
 *    request (`Failed to initialize samplers: failed to parse grammar`),
 *    including MCP tools we do not author,
 *  - on every wire: make unspecified containers explicitly open (item-less
 *    array `items: {}`, keyless nested object `additionalProperties: true`) —
 *    constrained decoders read a missing `items` / `additionalProperties` as
 *    "none" (`openSilentContainer`),
 *  - on loopback only: `additionalProperties: false` + `strict: true`
 *    (hosted OpenAI rejects strict schemas with optional properties).
 *
 * `required` is deliberately left untouched: llama.cpp / XGrammar handle
 * optional properties natively. Handler-side caps (`OFFICE_LIMITS`, airlock)
 * stay the source of truth for how large a payload may be.
 */

import type { ProviderToolDefinition } from "./openai-compatible-gateway.js";

/**
 * llama.cpp `llama-grammar.cpp` rejects GBNF `{n,m}` once `m` reaches
 * `MAX_REPETITION_THRESHOLD` (2000, inclusive — `{0,2000}` fails). JSON
 * Schema `maxItems`/`maxLength` compile to exactly those repetitions, and
 * one oversized field poisons the combined tool grammar. Stay well under
 * the cap; renderers still enforce their own limits after the call is parsed.
 * @provenance external
 */
export const GRAMMAR_SAFE_MAX_REPETITION = 1024;

const REPETITION_KEYS = ["maxItems", "minItems", "maxLength", "minLength"] as const;

/** JSON-schema keywords whose values are themselves schemas (or maps/lists of schemas). */
const SCHEMA_MAP_KEYS = ["properties", "$defs", "definitions"] as const;
const SCHEMA_LIST_KEYS = ["anyOf", "oneOf", "allOf", "prefixItems"] as const;
const SCHEMA_CHILD_KEYS = ["items", "additionalItems", "contains", "not"] as const;

/**
 * Copy a renderer/handler `maxItems` onto a JSON Schema only when llama.cpp
 * can compile it. Oversized bounds are omitted — the handler still enforces.
 */
export function jsonSchemaMaxItems(limit: number): { maxItems: number } | Record<string, never> {
  return limit > GRAMMAR_SAFE_MAX_REPETITION ? {} : { maxItems: limit };
}

export type WireToolSchemaOptions = {
  /**
   * Close every object that didn't set `additionalProperties` (after the
   * silent containers were opened). Loopback grammar stacks only — hosted
   * OpenAI rejects closed strict schemas with optional properties.
   */
  closeObjects: boolean;
  /**
   * Mark each function `strict: true`. A strict grammar writes declared keys in
   * declared order, so the serving identity that lost arguments to it goes
   * without (`toolGrammarRung`).
   */
  strict: boolean;
};

function stripUnsafeRepetition(schema: Record<string, unknown>): void {
  for (const key of REPETITION_KEYS) {
    const value = schema[key];
    if (typeof value === "number" && value > GRAMMAR_SAFE_MAX_REPETITION) {
      delete schema[key];
    }
  }
}

/** Keywords that give an object its keys some other way than `properties`. */
const OTHER_PROPERTY_SOURCES = ["patternProperties", "anyOf", "oneOf", "allOf", "$ref"] as const;

function schemaTypes(schema: Record<string, unknown>): unknown[] {
  return Array.isArray(schema.type) ? schema.type : [schema.type];
}

function declaresNoProperties(schema: Record<string, unknown>): boolean {
  const properties = schema.properties;
  const empty =
    properties === undefined ||
    (typeof properties === "object" && properties !== null && Object.keys(properties).length === 0);
  return empty && OTHER_PROPERTY_SOURCES.every((key) => schema[key] === undefined);
}

/**
 * Strict-mode and constrained-decoding servers (Splash / llguidance, vLLM /
 * SGLang XGrammar, hosted routers in front of them) read an author's silence
 * as "nothing": an array without `items` may hold no element, an object
 * without `additionalProperties` no key. An item-less `rows` array let the
 * model write only `[]`, ten identical retries. So on EVERY wire an item-less
 * array takes any item and a NESTED object that declares no keys stays open
 * (its shape lives in the description) — openness made explicit, nothing
 * closed. A property-less ROOT is a no-argument tool.
 */
function openSilentContainer(schema: Record<string, unknown>, isRoot: boolean): void {
  const types = schemaTypes(schema);
  const isObjectSchema =
    types.includes("object") ||
    (schema.type === undefined && typeof schema.properties === "object");
  if (
    isObjectSchema &&
    !isRoot &&
    schema.additionalProperties === undefined &&
    declaresNoProperties(schema)
  ) {
    schema.additionalProperties = true;
  }
  if (
    types.includes("array") &&
    schema.items === undefined &&
    schema.prefixItems === undefined &&
    schema.unevaluatedItems === undefined
  ) {
    schema.items = {};
  }
}

/** Loopback only: every object that still says nothing about extra keys takes none. */
function closeObjectNode(schema: Record<string, unknown>): void {
  const isObjectSchema =
    schemaTypes(schema).includes("object") ||
    (schema.type === undefined && typeof schema.properties === "object");
  if (isObjectSchema && schema.additionalProperties === undefined) {
    schema.additionalProperties = false;
  }
}

function transformSchemaNode(node: unknown, closeObjects: boolean, isRoot = false): unknown {
  if (Array.isArray(node)) {
    return node.map((child) => transformSchemaNode(child, closeObjects));
  }
  if (!node || typeof node !== "object") return node;

  const schema = { ...(node as Record<string, unknown>) };
  stripUnsafeRepetition(schema);
  openSilentContainer(schema, isRoot);
  if (closeObjects) closeObjectNode(schema);

  for (const key of SCHEMA_MAP_KEYS) {
    const map = schema[key];
    if (map && typeof map === "object" && !Array.isArray(map)) {
      schema[key] = Object.fromEntries(
        Object.entries(map as Record<string, unknown>).map(([k, v]) => [
          k,
          transformSchemaNode(v, closeObjects)
        ])
      );
    }
  }
  for (const key of SCHEMA_LIST_KEYS) {
    const list = schema[key];
    if (Array.isArray(list)) {
      schema[key] = list.map((child) => transformSchemaNode(child, closeObjects));
    }
  }
  for (const key of SCHEMA_CHILD_KEYS) {
    if (schema[key] && typeof schema[key] === "object") {
      schema[key] = transformSchemaNode(schema[key], closeObjects);
    }
  }
  if (schema.additionalProperties && typeof schema.additionalProperties === "object") {
    schema.additionalProperties = transformSchemaNode(schema.additionalProperties, closeObjects);
  }

  return schema;
}

/**
 * Shape tool schemas for the provider wire. Always drops GBNF-uncompilable
 * repetition bounds (every provider, including Tailscale `custom` llama.cpp).
 * `closeObjects` and `strict` are the loopback-only grammar marks.
 *
 * Input definitions are never mutated (they are shared across turns and cached).
 */
export function toWireToolDefinitions(
  tools: ProviderToolDefinition[],
  options: WireToolSchemaOptions
): ProviderToolDefinition[] {
  return tools.map((tool) => {
    if (tool.type !== "function") return tool;
    return {
      ...tool,
      function: {
        ...tool.function,
        ...(options.strict ? { strict: true } : {}),
        ...(tool.function.parameters
          ? {
              parameters: transformSchemaNode(
                tool.function.parameters,
                options.closeObjects,
                true
              ) as Record<string, unknown>
            }
          : {})
      }
    };
  });
}

/** Loopback alias — close objects + `strict: true`. */
export function toStrictToolDefinitions(tools: ProviderToolDefinition[]): ProviderToolDefinition[] {
  return toWireToolDefinitions(tools, { closeObjects: true, strict: true });
}
