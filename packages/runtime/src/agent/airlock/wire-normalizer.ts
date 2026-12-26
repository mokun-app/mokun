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
import { trimEnds } from "../../utils/char-trim.js";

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
  return value;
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

function singletonString(value: Record<string, unknown>): string | undefined {
  const entries = Object.entries(value);
  return entries.length === 1 && typeof entries[0]![1] === "string" ? entries[0]![1] : undefined;
}

/**
 * A declared name with junk fused on: `title=Q3 Report `, `path] == "a.pdf" `,
 * `path=a.pdf" `, `path document_1.pdf#p=1-3`, `code] `. The name must end at a
 * non-identifier character, so a real key that merely starts with a declared
 * name (`pathname`) never matches.
 */
const MANGLED_KEY_RE =
  /^\s*([A-Za-z_][A-Za-z0-9_]*)(?=[^A-Za-z0-9_])\s*\]?\s*(?:==?|:)?\s*([\s\S]*?)\s*$/;

/** Normalization note that marks a mangled declared key — evidence of an order-enforcing tool grammar. */
export const MANGLED_KEY_NOTE = "mangled_key:";

/**
 * Keys a tool grammar mangled. A server that builds a grammar from the tool
 * schema writes declared properties in DECLARED order and forbids a declared
 * name among the extra keys: a model that writes `limit` before `path` (or
 * `files` before `code`) can no longer emit the earlier key, and its text
 * comes out fused with junk — `"path document_1.pdf#p=1-3": 1`,
 * `"code] ": []` (the whole program lost). Every such key is noted
 * (`mangled_key:`) as evidence for the transport plane; what is recoverable is
 * repaired: the fused value goes to its name, and a value that fits exactly
 * one absent property goes there. Anything ambiguous stays as sent.
 */
function repairGluedKeys(
  value: Record<string, unknown>,
  properties: Record<string, unknown>,
  pointer: string,
  notes: string[]
): Record<string, unknown> {
  let out: Record<string, unknown> | undefined;
  for (const [key, item] of Object.entries(value)) {
    if (key in properties) continue;
    const match = MANGLED_KEY_RE.exec(key);
    const name = match?.[1];
    if (!match || !name || !(name in properties)) continue;
    notes.push(`${MANGLED_KEY_NOTE}${pointer}${name}`);
    const current: Record<string, unknown> = out ?? { ...value };
    const glued = trimEnds(match[2] ?? "", "\"'", true);
    const nameSchema = properties[name];
    const nameTakesText =
      isRecord(nameSchema) && nameSchema.type === "string" && !(name in current);
    const target = placeOrphanValue(item, properties, current, name);
    if (target) {
      out = current;
      delete out[key];
      out[target] = item;
      notes.push(`repair_glued_key:${pointer}${name}`);
      if (target !== name) notes.push(`place_orphan_value:${pointer}${target}`);
      if (glued && target !== name && nameTakesText && !arrayMentions(item, glued))
        out[name] = glued;
      continue;
    }
    if (glued && nameTakesText) {
      // `"path document_1.pdf#p=1-3": 1` — the name and its value are both in
      // the key. The value after it is the grammar's filler when it fits no
      // slot (dropped); one that fits several is real data with an unclear
      // target and stays under its key, untouched.
      out = current;
      out[name] = glued;
      notes.push(`repair_glued_key:${pointer}${name}`);
      if (fittingSlots(item, properties, current).length === 0) {
        delete out[key];
        notes.push(`drop_grammar_filler:${pointer}${name}`);
      }
    }
  }
  return out ?? value;
}

function placeOrphanValue(
  item: unknown,
  properties: Record<string, unknown>,
  present: Record<string, unknown>,
  name: string
): string | undefined {
  const candidates = fittingSlots(item, properties, present);
  if (candidates.includes(name)) return name;
  if (candidates.length === 1) return candidates[0];
  return candidates.includes(`${name}s`) ? `${name}s` : undefined;
}

/** Absent properties whose schema the value fits. */
function fittingSlots(
  item: unknown,
  properties: Record<string, unknown>,
  present: Record<string, unknown>
): string[] {
  return Object.entries(properties)
    .filter(([prop, schema]) => !(prop in present) && isRecord(schema) && fitsSchema(item, schema))
    .map(([prop]) => prop);
}

function fitsSchema(item: unknown, schema: Record<string, unknown>): boolean {
  switch (schema.type) {
    case "array": {
      if (!Array.isArray(item)) return false;
      if (item.length === 0 || !isRecord(schema.items)) return true;
      return fitsSchema(item[0], schema.items);
    }
    case "object": {
      if (!isRecord(item)) return false;
      const required = Array.isArray(schema.required) ? schema.required : [];
      if (!required.every((key) => typeof key === "string" && key in item)) return false;
      const declared = isRecord(schema.properties) ? Object.keys(schema.properties) : [];
      return declared.length === 0 || Object.keys(item).some((key) => declared.includes(key));
    }
    case "string":
      return typeof item === "string" || (isRecord(item) && singletonString(item) !== undefined);
    case "number":
    case "integer":
      return typeof item === "number";
    case "boolean":
      return typeof item === "boolean";
    default:
      return false;
  }
}

function arrayMentions(item: unknown, text: string): boolean {
  if (!Array.isArray(item)) return false;
  return item.some(
    (entry) =>
      entry === text || (isRecord(entry) && Object.values(entry).some((field) => field === text))
  );
}

/** Normalization note that marks target keys an order-enforcing grammar foreclosed (`foreclosed_key:/path|paths|ref<limit`). */
export const FORECLOSED_KEY_NOTE = "foreclosed_key:";

/**
 * The silent twin of a mangled key. On a grammar that writes root keys in
 * DECLARED order, a model that starts with `limit` cannot write `path`
 * (declared before it): the JSON stays valid, the key is simply absent, and
 * the handler answers "requires path" to a retry that cannot change. When a
 * call names none of its tool's target keys (`tools/tool-arg-targets.ts`) but
 * carries a key declared after one of them, that is the same evidence class —
 * one note, naming the targets and the first later key. A call that only
 * carries keys declared before every target lost nothing to the grammar.
 *
 * Structure only: declared order, key presence. A value carries a target only
 * when it is not empty (`""`, `[]`, `{}`): a model the grammar walked past
 * `path` fills the later `edits: []` and `patch: ""` slots with nothing. An
 * empty key written BEFORE the closing key still shows that its slot was open,
 * so it keeps the call silent. The caller decides whether the transport carried
 * such a grammar; on any other the same shape is an ordinary omission the
 * handler answers.
 */
export function foreclosedTargetNotes(
  args: Record<string, unknown>,
  schema: Record<string, unknown> | undefined,
  targets: readonly string[] | undefined,
  companions?: Readonly<Record<string, readonly string[]>>
): string[] {
  const declared = isRecord(schema?.properties) ? Object.keys(schema.properties) : [];
  if (!targets?.length || targets.some((key) => carriesValue(args, key))) {
    return foreclosedCompanionNotes(args, declared, companions);
  }
  const firstTarget = Math.min(
    ...targets.map((key) => declared.indexOf(key)).filter((index) => index >= 0)
  );
  if (!Number.isFinite(firstTarget)) return [];
  const later = declared.slice(firstTarget + 1).find((key) => key in args);
  if (!later || targets.includes(later)) return [];
  return [`${FORECLOSED_KEY_NOTE}/${targets.join("|")}<${later}`];
}

/** A slot filled with a language's spelling of "no value" (`"None"`, `"null"`) is as empty as `""`. */
const NULL_SPELLINGS: ReadonlySet<string> = new Set(["None", "null", "nil", "undefined"]);

/** A string that only spells "no value" — a grammar slot the model filled with nothing. */
export function isNullSpelling(value: unknown): boolean {
  return typeof value === "string" && NULL_SPELLINGS.has(value.trim());
}

function carriesValue(args: Record<string, unknown>, key: string): boolean {
  const value = args[key];
  if (value === undefined || value === null || value === "") return false;
  if (isNullSpelling(value)) return false;
  if (Array.isArray(value)) return value.length > 0;
  return !isRecord(value) || Object.keys(value).length > 0;
}

/**
 * A key carried without any of its companions, one of which is declared before
 * it: the same loss as a missing target, with the target already present. A
 * companion may also sit on every entry of the carried array (`edits[].path`).
 * An empty partner counts only when it was written before the carried key.
 */
function foreclosedCompanionNotes(
  args: Record<string, unknown>,
  declared: readonly string[],
  companions: Readonly<Record<string, readonly string[]>> | undefined
): string[] {
  return Object.entries(companions ?? {}).flatMap(([key, partners]) => {
    const keyIndex = declared.indexOf(key);
    if (keyIndex < 0 || !carriesValue(args, key)) return [];
    const present = partners.some((partner) => {
      const index = declared.indexOf(partner);
      return (
        carriesValue(args, partner) ||
        (partner in args && index >= 0 && index < keyIndex) ||
        everyEntryCarries(args[key], partner)
      );
    });
    if (present) return [];
    const earlier = partners.some((partner) => {
      const index = declared.indexOf(partner);
      return index >= 0 && index < keyIndex;
    });
    return earlier ? [`${FORECLOSED_KEY_NOTE}/${partners.join("|")}<${key}`] : [];
  });
}

function everyEntryCarries(value: unknown, partner: string): boolean {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every((entry) => isRecord(entry) && carriesValue(entry, partner))
  );
}

/** Notes that prove the native channel's grammar enforces declared key order. */
export function isArgumentOrderEvidence(note: string): boolean {
  return note.startsWith(MANGLED_KEY_NOTE) || note.startsWith(FORECLOSED_KEY_NOTE);
}

/**
 * True when a call wrote two declared root keys against the schema's order —
 * something a grammar that writes declared order cannot produce.
 */
export function writesDeclaredKeysOutOfOrder(
  rawArguments: string,
  schema: Record<string, unknown> | undefined
): boolean {
  const declared = isRecord(schema?.properties) ? Object.keys(schema.properties) : [];
  const parsed = parseJsonLenient(rawArguments);
  if (!parsed.ok || !isRecord(parsed.value)) return false;
  const positions = Object.keys(parsed.value)
    .map((key) => declared.indexOf(key))
    .filter((position) => position >= 0);
  return positions.some((position, index) => index > 0 && position < positions[index - 1]!);
}

/** Target groups a grammar foreclosed, with the later key that closed them, from the notes. */
export function foreclosedTargets(
  normalizations: readonly string[]
): Array<{ targets: string[]; after: string }> {
  return normalizations
    .filter((note) => note.startsWith(FORECLOSED_KEY_NOTE))
    .map((note) => {
      const [group = "", after = ""] = note
        .slice(FORECLOSED_KEY_NOTE.length)
        .replace(/^\/+/, "")
        .split("<");
      return { targets: group.split("|").filter(Boolean), after };
    })
    .filter((entry) => entry.targets.length > 0 && entry.after);
}

/**
 * Declared arguments whose key arrived mangled and could not be repaired
 * (`"code] ": []` — the program itself is gone). Names, from the notes.
 */
export function unrecoveredMangledArguments(normalizations: readonly string[]): string[] {
  const repaired = new Set(
    normalizations
      .filter((note) => note.startsWith("repair_glued_key:"))
      .map((note) => note.slice("repair_glued_key:".length))
  );
  return [
    ...new Set(
      normalizations
        .filter((note) => note.startsWith(MANGLED_KEY_NOTE))
        .map((note) => note.slice(MANGLED_KEY_NOTE.length))
        .filter((pointer) => !repaired.has(pointer))
        .map((pointer) => pointer.replace(/^\/+/, ""))
    )
  ];
}
