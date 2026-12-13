/**
 * `JSON.stringify` of a large plain value as a sequence of pieces: the text of
 * the pieces joined is exactly what `JSON.stringify` returns, but no piece
 * costs more than a few milliseconds to produce, so a consumer can hand the
 * event loop back between them (and stream them out) instead of building one
 * multi-megabyte string in a single call.
 */

import { isRecord } from "./unknown-record.js";

/**
 * Elements of a long array serialized by one `JSON.stringify` call.
 * @provenance design
 */
const ARRAY_ELEMENTS_PER_PIECE = 512;
/**
 * Characters of a long string escaped by one `JSON.stringify` call.
 * @provenance design
 */
const STRING_CHARS_PER_PIECE = 262_144;
/**
 * Containers nested deeper than this are written whole.
 * @provenance cap
 */
const MAX_SPLIT_DEPTH = 8;

/** An object `JSON.stringify` writes key by key: a class instance (`Date`, `Map`) has its own rules. */
function isKeyedObject(value: unknown): boolean {
  if (!isRecord(value)) return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

const isLongString = (value: unknown): value is string =>
  typeof value === "string" && value.length > STRING_CHARS_PER_PIECE;

const splits = (value: unknown, depth: number): boolean =>
  isLongString(value) ||
  (depth < MAX_SPLIT_DEPTH && (Array.isArray(value) || isKeyedObject(value)));

/**
 * Pieces of `JSON.stringify(value)`. An array of more than 512 elements is cut
 * into runs of elements; a shorter array and a plain object are written part by
 * part, so a few huge children (a document's units) are cut in turn, and a
 * string of more than 256 K characters is cut where no surrogate pair is split.
 * Any other value (a number, a class instance) is one piece, and nothing is
 * yielded for a value `JSON.stringify` returns `undefined` for.
 */
export function* jsonPieces(value: unknown, depth = 0): Generator<string> {
  if (!splits(value, depth)) {
    const text = JSON.stringify(value);
    if (text !== undefined) yield text;
  } else if (isLongString(value)) {
    yield* stringPieces(value);
  } else if (Array.isArray(value)) {
    yield* arrayPieces(value, depth);
  } else {
    yield* objectPieces(value as Record<string, unknown>, depth);
  }
}

function* stringPieces(text: string): Generator<string> {
  yield '"';
  for (let from = 0; from < text.length; ) {
    let to = Math.min(text.length, from + STRING_CHARS_PER_PIECE);
    const last = text.charCodeAt(to - 1);
    // A pair cut in two would be escaped as two lone surrogates.
    if (to < text.length && last >= 0xd800 && last <= 0xdbff) to += 1;
    yield JSON.stringify(text.slice(from, to)).slice(1, -1);
    from = to;
  }
  yield '"';
}

function* arrayPieces(items: readonly unknown[], depth: number): Generator<string> {
  yield "[";
  if (items.length > ARRAY_ELEMENTS_PER_PIECE) {
    for (let from = 0; from < items.length; from += ARRAY_ELEMENTS_PER_PIECE) {
      const run = JSON.stringify(items.slice(from, from + ARRAY_ELEMENTS_PER_PIECE));
      yield (from > 0 ? "," : "") + run.slice(1, -1);
    }
  } else {
    for (const [index, item] of items.entries()) {
      if (index > 0) yield ",";
      if (splits(item, depth + 1)) yield* jsonPieces(item, depth + 1);
      else yield JSON.stringify(item) ?? "null";
    }
  }
  yield "]";
}

function* objectPieces(object: Record<string, unknown>, depth: number): Generator<string> {
  yield "{";
  let first = true;
  for (const [key, item] of Object.entries(object)) {
    const name = `${first ? "" : ","}${JSON.stringify(key)}:`;
    if (splits(item, depth + 1)) {
      yield name;
      yield* jsonPieces(item, depth + 1);
    } else {
      const text = JSON.stringify(item);
      if (text === undefined) continue;
      yield name + text;
    }
    first = false;
  }
  yield "}";
}
