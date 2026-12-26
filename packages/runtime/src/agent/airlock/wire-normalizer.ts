import { parseJsonLenient } from "../dialect/json-repair.js";
import {
  decodeStringifiedContainer,
  itemsMayBeText,
  jsonFenceBody,
  looksLikeContainerText
} from "./string-container.js";
import {
  argumentKey,
  exactScalarFromText,
  parseToolArgumentsJson
} from "../dialect/tool-arg-json.js";
import { stripIntentField } from "../../tools/intent-field.js";
import { leakedCallMarkupNotes } from "./leaked-call-markup.js";
import { truncatedQuoteNotes } from "./truncated-quote.js";
import { isRecord } from "../../utils/unknown-record.js";
import { repairGluedKeys, singletonString } from "./grammar-key-order.js";

export interface WireNormalizationResult {
  value: Record<string, unknown>;
  normalizations: string[];
  /** The model's one-line plan from the injected `i` field, when it wrote one. */
  intent?: string;
}

export function normalizeWireArguments(
  raw: string,
  schema?: Record<string, unknown>
): WireNormalizationResult | null {
  const notes: string[] = [];
  let source = raw.trim();
  const fenced = jsonFenceBody(source);
  if (fenced) {
    source = fenced;
    notes.push("strip_json_fence");
  }
  let parsed: unknown;
  try {
    parsed = parseToolArgumentsJson(source);
  } catch {
    const repaired = parseJsonLenient(source, { extractFromProse: true, expectRoot: "object" });
    if (!repaired.ok) return null;
    parsed = repaired.value;
    notes.push("repair_json_wire");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  // `i` is a transport field the tool surface injected, never a tool argument.
  // Removing it here — before schema normalization — is what keeps every
  // handler and every validator unaware that intent tracing exists at all.
  const { args: withoutIntent, intent } = stripIntentField(parsed as Record<string, unknown>);
  const value = normalizeBySchema(withoutIntent, schema, "/", notes);
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  notes.push(...truncatedQuoteNotes(value), ...leakedCallMarkupNotes(value));
  return {
    value: value as Record<string, unknown>,
    normalizations: notes,
    ...(intent ? { intent } : {})
  };
}

function normalizeBySchema(
  value: unknown,
  schema: Record<string, unknown> | undefined,
  pointer: string,
  notes: string[]
): unknown {
  const type = schema?.type;
  if ((type === "array" || type === "object") && typeof value === "string") {
    const decoded = decodeStringifiedContainer(value, type);
    if (decoded) {
      value = decoded.value;
      notes.push(`${decoded.repaired ? "repair" : "decode"}_stringified_${type}:${pointer}`);
    } else if (looksLikeContainerText(value, type)) {
      notes.push(`unreadable_stringified_${type}:${pointer}`);
    }
  }
  // Local models often pass a bare string where the schema wants an array
  // (e.g. web_search `queries: "blue whale facts"` instead of `["…"]`).
  // Wrap as a single element — never invent comma-splits or drop the value —
  // and only where a string can be an item: prose wrapped into an array of
  // objects would report the wrong cause.
  if (type === "array" && typeof value === "string" && itemsMayBeText(schema)) {
    const trimmed = value.trim();
    if (trimmed) {
      notes.push(`wrap_string_as_array:${pointer}`);
      value = [trimmed];
    }
  }
  if (type === "boolean" && typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    if (normalized === "true" || normalized === "false") {
      notes.push(`coerce_string_boolean:${pointer}`);
      value = normalized === "true";
    }
  }
  // `paths: [{"path": "a.pdf"}]` — a string slot sent as a one-field object.
  if (type === "string" && isRecord(value)) {
    const unwrapped = singletonString(value);
    if (unwrapped !== undefined) {
      notes.push(`unwrap_singleton_object:${pointer}`);
      return unwrapped;
    }
  }
  const retyped = retypeScalar(value, schema);
  if (retyped !== undefined) {
    notes.push(`coerce_${typeof value}_${typeof retyped}:${pointer}`);
    return retyped;
  }
  if (type === "array" && Array.isArray(value)) {
    const itemSchema = isRecord(schema?.items) ? schema.items : undefined;
    return value.map((item, index) =>
      normalizeBySchema(item, itemSchema, `${pointer}${index}/`, notes)
    );
  }
  if (type === "object" && isRecord(value)) {
    return normalizeObjectBySchema(value, schema, pointer, notes);
  }
  return value;
}

function normalizeObjectBySchema(
  value: Record<string, unknown>,
  schema: Record<string, unknown> | undefined,
  pointer: string,
  notes: string[]
): unknown {
  const properties = isRecord(schema?.properties) ? schema.properties : {};
  const required = Array.isArray(schema?.required) ? schema.required : [];
  return Object.fromEntries(
    Object.entries(
      trimPaddedKeys(repairGluedKeys(value, properties, pointer, notes), pointer, notes)
    )
      .filter(([key, item]) => {
        if (item !== null || required.includes(key)) return true;
        const slot = properties[key];
        if (!isRecord(slot) || allowsNull(slot)) return true;
        notes.push(`drop_null_argument:${pointer}${key}`);
        return false;
      })
      .map(([key, item]) => [
        key,
        normalizeBySchema(
          item,
          isRecord(properties[key]) ? properties[key] : undefined,
          `${pointer}${key}/`,
          notes
        )
      ])
  );
}

/**
 * A key with surrounding whitespace or a stray colon/quote (`"id "`, `"meta:"`)
 * is a generation slip, never a name the model meant; an exact key of the
 * trimmed name wins over its padded twin.
 */
function trimPaddedKeys(
  value: Record<string, unknown>,
  pointer: string,
  notes: string[]
): Record<string, unknown> {
  let out: Record<string, unknown> | undefined;
  for (const [key, item] of Object.entries(value)) {
    const name = argumentKey(value, key);
    if (name === key || !/^[A-Za-z_]\w*$/.test(name)) continue;
    out ??= { ...value };
    delete out[key];
    out[name] = item;
    notes.push(`trim_padded_key:${pointer}${name}`);
  }
  return out ?? value;
}

/** Whether `null` is a legal value of the slot, in any of the ways a schema can say so. */
function allowsNull(schema: Record<string, unknown>): boolean {
  if (schema.type === "null" || schema.const === null || schema.nullable === true) return true;
  if (Array.isArray(schema.type) && schema.type.includes("null")) return true;
  if (Array.isArray(schema.enum) && schema.enum.includes(null)) return true;
  return [schema.anyOf, schema.oneOf].some(
    (branches) =>
      Array.isArray(branches) && branches.some((branch) => isRecord(branch) && allowsNull(branch))
  );
}

/**
 * A string in a number slot, or a number in a string slot, when the conversion
 * loses nothing: the text prints back from the number it names (`"200"`, never
 * `"2.0"`, `"1e3"` or `" 7"`), and a number becomes text only as a safe
 * integer, since the written form of a float is gone once parsed. Slots that
 * branch (`anyOf`/`oneOf`) or whose `enum`/`const` the result would miss are
 * left to the validator.
 */
function retypeScalar(value: unknown, schema: Record<string, unknown> | undefined): unknown {
  if (!schema || schema.anyOf || schema.oneOf) return undefined;
  let converted: string | number | undefined;
  if (typeof value === "string" && (schema.type === "integer" || schema.type === "number")) {
    const scalar = value === value.trim() ? exactScalarFromText(value) : undefined;
    if (typeof scalar === "number" && (schema.type === "number" || Number.isInteger(scalar)))
      converted = scalar;
  } else if (typeof value === "number" && schema.type === "string" && Number.isSafeInteger(value)) {
    converted = String(value);
  }
  if (converted === undefined) return undefined;
  if (Array.isArray(schema.enum) && !schema.enum.includes(converted)) return undefined;
  if ("const" in schema && schema.const !== converted) return undefined;
  return converted;
}
