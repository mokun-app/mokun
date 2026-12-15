import { parseJsonLenient } from "../../tools/json-repair.js";
import { isRepairableJsonText } from "../../tools/tool-arg-normalize.js";
import { isRecord } from "../../utils/unknown-record.js";
import { noteSuppressedError, unknownErrorMessage } from "../../utils/unknown-error.js";

/** The trimmed body of a text that is one ``` or ```json fence; undefined for any other text. */
export function jsonFenceBody(text: string): string | undefined {
  const open = /^```(?:json)?/i.exec(text)?.[0].length;
  if (open === undefined || text.length < open + 3 || !text.endsWith("```")) return undefined;
  return text.slice(open, -3).trim();
}

function unfence(text: string): string {
  return jsonFenceBody(text.trim()) ?? text;
}

export interface DecodedContainer {
  value: unknown;
  /** The text needed JSON syntax repair (a trailing comma, text after the closing bracket). */
  repaired: boolean;
}

/**
 * The container a string stands for at an array/object slot, or undefined when
 * it is anything else (a scalar, a quoted string, prose, a container of the
 * other kind): the caller then keeps the text as it came. A model that encodes
 * twice sends a string holding the JSON of the container; that inner text is
 * decoded too. An object is accepted at an array slot because the semantic
 * rules turn a single object into a one-item list.
 */
export function decodeStringifiedContainer(
  text: string,
  type: "array" | "object"
): DecodedContainer | undefined {
  const parsed = parseEncodedContainer(text);
  if (parsed !== undefined && (isRecord(parsed) || (type === "array" && Array.isArray(parsed)))) {
    return { value: parsed, repaired: false };
  }
  const repaired = repairStringifiedContainer(unfence(text), type);
  return repaired === undefined ? undefined : { value: repaired, repaired: true };
}

/** Text that opens like the container of this slot but did not decode: its JSON is broken. */
export function looksLikeContainerText(text: string, type: "array" | "object"): boolean {
  return unfence(text)
    .trim()
    .startsWith(type === "array" ? "[" : "{");
}

function parseEncodedContainer(text: string): unknown {
  let value: unknown;
  let source = text;
  for (;;) {
    try {
      value = JSON.parse(unfence(source));
    } catch (error) {
      noteSuppressedError("string-container.parseEncodedContainer", error, "probe");
      return undefined;
    }
    if (typeof value !== "string") return value;
    source = value;
  }
}

/**
 * A string that is a JSON array/object with a syntax slip. Wrapping it as one
 * element would hand the tool JSON source as its first item. Repair runs only
 * on JSON syntax: bracketed prose such as "[Datum]" would become ["Datum"].
 */
function repairStringifiedContainer(text: string, type: "array" | "object"): unknown {
  const trimmed = text.trim();
  if (!trimmed.startsWith(type === "array" ? "[" : "{") || !isRepairableJsonText(trimmed)) {
    return undefined;
  }
  const parsed = parseJsonLenient(trimmed, { extractFromProse: true, expectRoot: "container" });
  if (!parsed.ok) return undefined;
  return Array.isArray(parsed.value) === (type === "array") ? parsed.value : undefined;
}

/** Whether a bare string can be one item of this array slot (items typed as text, or untyped). */
export function itemsMayBeText(schema: Record<string, unknown> | undefined): boolean {
  const items = isRecord(schema?.items) ? schema.items : undefined;
  const type = items?.type;
  return (
    type === undefined || type === "string" || (Array.isArray(type) && type.includes("string"))
  );
}

const BROKEN_CONTAINER_NOTE_RE = /^(repair|unreadable)_stringified_(array|object):(\/.*)$/;

/**
 * Characters of the broken JSON text shown before where it breaks (half as many after).
 * @provenance design
 */
const BREAK_CONTEXT_CHARS = 24;

function stringAtPointer(rawArguments: string, pointer: string): string | undefined {
  let node: unknown;
  try {
    node = JSON.parse(rawArguments);
  } catch (error) {
    noteSuppressedError("string-container.stringAtPointer", error, "probe");
    return undefined;
  }
  for (const key of pointer.split("/").filter(Boolean)) {
    node =
      isRecord(node) || Array.isArray(node) ? (node as Record<string, unknown>)[key] : undefined;
  }
  return typeof node === "string" ? node : undefined;
}

/** Where the text stops being JSON, as the parser says it, with the text around that place. */
function jsonBreak(text: string): string | undefined {
  try {
    JSON.parse(unfence(text));
    return undefined;
  } catch (error) {
    const message = unknownErrorMessage(error, "");
    const position = Number(/position (\d+)/.exec(message)?.[1]);
    if (!message || !Number.isFinite(position)) return message || undefined;
    const start = Math.max(0, position - BREAK_CONTEXT_CHARS);
    const around = text.slice(start, position + BREAK_CONTEXT_CHARS / 2);
    return `${message}; around «${start > 0 ? "…" : ""}${around}…»`;
  }
}

/**
 * Validation errors inside a container the wire normalizer repaired from JSON
 * text (or could not read at all) are caused by the text's syntax slip, not by the structure the model
 * meant: a lenient repair of misplaced brackets yields a shape nobody wrote, and
 * listing its mismatches sends the retry after the wrong cause. Each such
 * container is reported once, with where its text stops being JSON; errors
 * outside it stay as they are.
 */
export function attributeRepairedContainerErrors(
  errors: ReadonlyArray<{ path: string; message: string }>,
  normalizations: readonly string[],
  rawArguments: string
): Array<{ path: string; message: string }> {
  let remaining = [...errors];
  const attributed: Array<{ path: string; message: string }> = [];
  for (const note of normalizations) {
    const match = BROKEN_CONTAINER_NOTE_RE.exec(note);
    if (!match) continue;
    const [, how, kind, pointer] = match;
    if (pointer === undefined) continue;
    const inside = remaining.filter((error) => `${error.path}/`.startsWith(pointer));
    if (inside.length === 0) continue;
    remaining = remaining.filter((error) => !inside.includes(error));
    const where = jsonBreak(stringAtPointer(rawArguments, pointer) ?? "");
    attributed.push({
      path: pointer.replace(/\/$/, "") || "/",
      message:
        how === "repair"
          ? `was sent as JSON text that is not valid JSON${where ? ` (${where})` : ""}, and no reading of it fits the schema. Send it as a JSON ${kind} value, not a string, with every bracket closed in order`
          : `is JSON text that breaks${where ? ` (${where})` : ""}. Send it as a JSON ${kind} value, not a string, or fix that spot`
    });
  }
  return [...attributed, ...remaining];
}
