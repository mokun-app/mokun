/**
 * JSON Schema → the OpenAPI-3 subset Gemini `functionDeclarations[].parameters`
 * accepts (ai.google.dev/api/caching#Schema). Gemini 400s the whole request on
 * an unknown keyword (`additionalProperties`, `$schema`, `oneOf`, `const`, …)
 * or a string `format` other than `enum` / `date-time`, so every tool schema
 * is lowered here — one owner, never per tool.
 *
 * Lowering rules (lossy only where Gemini has no equivalent):
 * - `type: ["string", "null"]` → `type: "STRING"` + `nullable: true`
 * - `oneOf` → `anyOf`; `const` → single-value `enum`; `allOf` of objects merges
 * - local `$ref` (`#/$defs/x`, `#/definitions/x`) is inlined (depth-capped)
 * - `enum` survives only as strings; `required` keeps only declared properties
 * - a nested free-form object (no properties) becomes JSON text
 */
import { noteSuppressedError } from "../utils/unknown-error.js";
import { asRecord } from "../utils/unknown-record.js";

type JsonRecord = Record<string, unknown>;

const TYPE_NAMES: Readonly<Record<string, string>> = {
  string: "STRING",
  number: "NUMBER",
  integer: "INTEGER",
  boolean: "BOOLEAN",
  array: "ARRAY",
  object: "OBJECT",
  null: "NULL"
};

/** Keywords copied verbatim when their value has the right shape. */
const NUMERIC_KEYS = [
  "minimum",
  "maximum",
  "minItems",
  "maxItems",
  "minLength",
  "maxLength",
  "minProperties",
  "maxProperties"
] as const;

const FORMATS_BY_TYPE: Readonly<Record<string, ReadonlySet<string>>> = {
  STRING: new Set(["enum", "date-time"]),
  NUMBER: new Set(["float", "double"]),
  INTEGER: new Set(["int32", "int64"])
};

const MAX_REF_DEPTH = 8; // @provenance cap

interface LowerContext {
  root: JsonRecord;
  /** Nesting level: a free-form object below the root cannot travel as OBJECT. */
  depth: number;
  /** `$ref` hops taken on this path; only these count against MAX_REF_DEPTH. */
  refHops: number;
}

function resolveLocalRef(ref: string, ctx: LowerContext): JsonRecord | undefined {
  const match = /^#\/(\$defs|definitions)\/(.+)$/.exec(ref);
  if (!match) return undefined;
  const table = asRecord(ctx.root[match[1]!]);
  let name: string;
  try {
    name = decodeURIComponent(match[2]!);
  } catch (error) {
    noteSuppressedError("gemini-schema.ref", error, "best-effort");
    return undefined;
  }
  return asRecord(table?.[name.replace(/~1/g, "/").replace(/~0/g, "~")]);
}

function lowerType(raw: unknown): { type?: string; nullable?: boolean } {
  const names = (Array.isArray(raw) ? raw : [raw]).filter(
    (name): name is string => typeof name === "string" && name in TYPE_NAMES
  );
  const nullable = names.includes("null");
  const concrete = names.filter((name) => name !== "null");
  if (concrete.length === 0) return nullable ? { type: "NULL" } : {};
  // Gemini has no union type; the first concrete member is the declared one.
  return { type: TYPE_NAMES[concrete[0]!]!, ...(nullable ? { nullable: true } : {}) };
}

function mergeAllOf(schema: JsonRecord, ctx: LowerContext): JsonRecord {
  const parts = Array.isArray(schema.allOf) ? schema.allOf.map(asRecord) : [];
  if (parts.length === 0) return schema;
  const { allOf: _allOf, ...rest } = schema;
  const merged: JsonRecord = { ...rest };
  const properties: JsonRecord = { ...(asRecord(rest.properties) ?? {}) };
  const required = new Set<string>(Array.isArray(rest.required) ? (rest.required as string[]) : []);
  for (const part of parts) {
    const resolved = part && typeof part.$ref === "string" ? resolveLocalRef(part.$ref, ctx) : part;
    if (!resolved) continue;
    Object.assign(properties, asRecord(resolved.properties) ?? {});
    for (const key of Array.isArray(resolved.required) ? resolved.required : []) {
      if (typeof key === "string") required.add(key);
    }
    for (const [key, value] of Object.entries(resolved)) {
      if (key !== "properties" && key !== "required" && merged[key] === undefined) {
        merged[key] = value;
      }
    }
  }
  if (Object.keys(properties).length) merged.properties = properties;
  if (required.size) merged.required = [...required];
  return merged;
}

/** Sets `out` to an object of the lowered properties, when there are any. */
function lowerProperties(
  properties: JsonRecord,
  requiredNames: unknown,
  ctx: LowerContext,
  out: JsonRecord
): void {
  const lowered: JsonRecord = {};
  for (const [name, value] of Object.entries(properties)) {
    lowered[name] = lowerNode(value, { ...ctx, depth: ctx.depth + 1 });
  }
  if (Object.keys(lowered).length) {
    out.type = "OBJECT";
    out.properties = lowered;
    const required = Array.isArray(requiredNames)
      ? requiredNames.filter((key): key is string => typeof key === "string" && key in lowered)
      : [];
    if (required.length) out.required = [...new Set(required)];
  }
}

function lowerNode(raw: unknown, ctx: LowerContext): JsonRecord {
  let schema = asRecord(raw);
  if (!schema) return {};
  if (typeof schema.$ref === "string") {
    const target = ctx.refHops < MAX_REF_DEPTH ? resolveLocalRef(schema.$ref, ctx) : undefined;
    if (!target)
      return typeof schema.description === "string" ? { description: schema.description } : {};
    const { $ref: _ref, ...siblings } = schema;
    return lowerNode(
      { ...target, ...siblings },
      { ...ctx, depth: ctx.depth + 1, refHops: ctx.refHops + 1 }
    );
  }
  schema = mergeAllOf(schema, ctx);
  const out: JsonRecord = {};

  const variants = Array.isArray(schema.anyOf)
    ? schema.anyOf
    : Array.isArray(schema.oneOf)
      ? schema.oneOf
      : undefined;
  const { type: declared, nullable } = lowerType(schema.type);
  if (variants) {
    const lowered = variants
      .filter((variant) => asRecord(variant)?.type !== "null")
      .map((variant) => lowerNode(variant, { ...ctx, depth: ctx.depth + 1 }));
    const nullVariant = variants.some((variant) => asRecord(variant)?.type === "null");
    if (lowered.length === 1) Object.assign(out, lowered[0]);
    else if (lowered.length > 1) out.anyOf = lowered;
    if (nullVariant) out.nullable = true;
  }
  if (declared && !out.anyOf) out.type = declared;
  if (nullable) out.nullable = true;
  const type = typeof out.type === "string" ? out.type : undefined;

  if (typeof schema.title === "string") out.title = schema.title;
  if (typeof schema.description === "string") out.description = schema.description;
  if (typeof schema.format === "string" && type && FORMATS_BY_TYPE[type]?.has(schema.format)) {
    out.format = schema.format;
  }
  if (typeof schema.pattern === "string" && type === "STRING") out.pattern = schema.pattern;
  for (const key of NUMERIC_KEYS) {
    if (typeof schema[key] === "number" && Number.isFinite(schema[key])) out[key] = schema[key];
  }

  const enumValues = Array.isArray(schema.enum)
    ? schema.enum
    : schema.const !== undefined
      ? [schema.const]
      : undefined;
  if (enumValues && enumValues.length && enumValues.every((value) => typeof value === "string")) {
    out.enum = enumValues;
    if (!out.type) out.type = "STRING";
  }

  const properties = asRecord(schema.properties);
  if (properties && (type === "OBJECT" || !type)) {
    lowerProperties(properties, schema.required, ctx, out);
  }
  if (out.type === "OBJECT" && !out.properties && ctx.depth > 0) {
    // Gemini 400s a nested OBJECT without properties; a free-form object
    // travels as JSON text, which tool handlers already accept (coerceObject).
    out.type = "STRING";
    out.description = `${typeof out.description === "string" ? `${out.description} ` : ""}(JSON object)`;
  }
  if (type === "ARRAY") {
    const rawItems: unknown = schema.items;
    const items: unknown = Array.isArray(rawItems) ? (rawItems as unknown[])[0] : rawItems;
    // Gemini requires `items` on every ARRAY; an untyped list is a list of strings.
    const loweredItems = items ? lowerNode(items, { ...ctx, depth: ctx.depth + 1 }) : {};
    out.items = Object.keys(loweredItems).length ? loweredItems : { type: "STRING" };
  }
  return out;
}

/**
 * Lower a tool's JSON Schema to Gemini `parameters`. Undefined when the tool
 * takes no arguments — Gemini rejects an OBJECT without properties at the root.
 */
export function toGeminiParameters(schema: unknown): JsonRecord | undefined {
  const root = asRecord(schema);
  if (!root) return undefined;
  const lowered = lowerNode(root, { root, depth: 0, refHops: 0 });
  const properties = asRecord(lowered.properties);
  if (!properties || Object.keys(properties).length === 0) return undefined;
  return { ...lowered, type: "OBJECT" };
}
