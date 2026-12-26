/**
 * Reader for the Kiwi binary format a Figma `.fig` file is written in
 * (Evan Wallace's `kiwi-schema`, MIT): the file carries its own binary schema,
 * so a message decodes by that schema — field names come from the file, never
 * from a table here. Format notes mirror `kiwi-schema`'s `ByteBuffer` and the
 * MIT-licensed reader in Sketch's `fig2sketch` (`figformat/kiwi.py`).
 *
 * Decoding is generic: messages become plain objects keyed by field name,
 * enums their member name, `byte[]` a `Uint8Array`, 64-bit integers `bigint`.
 */

export type KiwiValue =
  boolean | number | bigint | string | Uint8Array | KiwiValue[] | { [field: string]: KiwiValue };

export type KiwiKind = "ENUM" | "STRUCT" | "MESSAGE";

export interface KiwiField {
  name: string;
  /** A primitive (`bool`, `byte`, …) or a definition name; null for enum members. */
  type: string | null;
  isArray: boolean;
  /** Message field id, or the enum member's value. */
  value: number;
}

export interface KiwiDefinition {
  name: string;
  kind: KiwiKind;
  fields: KiwiField[];
}

export interface KiwiSchema {
  definitions: KiwiDefinition[];
}

const KIWI_PRIMITIVES = [
  "bool",
  "byte",
  "int",
  "uint",
  "float",
  "string",
  "int64",
  "uint64"
] as const;
export const KIWI_KINDS: readonly KiwiKind[] = ["ENUM", "STRUCT", "MESSAGE"];

export class KiwiFormatError extends Error {}

/** Thrown when a document would decode to more values than its size can honestly hold. */
export class KiwiBudgetError extends KiwiFormatError {}

/**
 * Decoded-value budget, in cells (an object costs {@link OBJECT_CELLS}, each
 * property and array element one). Honest documents stay near one cell per
 * byte; a hostile one packs several cells into each byte, so the budget is a
 * multiple of the data size, capped by what the heap can hold.
 * @provenance cap
 */
const CELLS_PER_BYTE = 4;
const CELL_SLACK = 1024; // @provenance cap
const MAX_CELLS = 48_000_000; // @provenance cap
const OBJECT_CELLS = 4; // @provenance cap

/**
 * Nesting bound: a corrupt or hostile file must not overflow the stack.
 * @provenance cap
 */
const MAX_DEPTH = 256;

const float32 = new Float32Array(1);
const int32 = new Int32Array(float32.buffer);

class KiwiReader {
  private index = 0;
  private readonly decoder = new TextDecoder("utf-8");

  constructor(private readonly data: Uint8Array) {}

  get offset(): number {
    return this.index;
  }

  byte(): number {
    if (this.index >= this.data.length) throw new KiwiFormatError("Unexpected end of data.");
    return this.data[this.index++]!;
  }

  bool(): boolean {
    return this.byte() !== 0;
  }

  uint(): number {
    let value = 0;
    for (let shift = 0; shift < 35; shift += 7) {
      const byte = this.byte();
      value |= (byte & 127) << shift;
      if (byte < 128) break;
    }
    return value >>> 0;
  }

  int(): number {
    const value = this.uint() | 0;
    return value & 1 ? ~(value >>> 1) : value >>> 1;
  }

  uint64(): bigint {
    let value = 0n;
    let shift = 0n;
    let byte: number;
    while ((byte = this.byte()) & 128 && shift < 56n) {
      value |= BigInt(byte & 127) << shift;
      shift += 7n;
    }
    return value | (BigInt(byte) << shift);
  }

  int64(): bigint {
    const value = this.uint64();
    return value & 1n ? ~(value >> 1n) : value >> 1n;
  }

  float(): number {
    const first = this.byte();
    if (first === 0) return 0;
    let bits = first | (this.byte() << 8) | (this.byte() << 16) | (this.byte() << 24);
    // The exponent is stored first so small values fit one byte: rotate it back.
    bits = (bits << 23) | (bits >>> 9);
    int32[0] = bits;
    return float32[0]!;
  }

  string(): string {
    const end = this.data.indexOf(0, this.index);
    if (end < 0) throw new KiwiFormatError("Unterminated string.");
    const text = this.decoder.decode(this.data.subarray(this.index, end));
    this.index = end + 1;
    return text;
  }

  bytes(): Uint8Array {
    const length = this.uint();
    if (this.index + length > this.data.length) {
      throw new KiwiFormatError("Byte array runs past the end of data.");
    }
    const out = new Uint8Array(this.data.subarray(this.index, this.index + length));
    this.index += length;
    return out;
  }
}

/** The binary schema at the start of a Kiwi stream (`decodeBinarySchema`). */
export function decodeKiwiSchema(data: Uint8Array): KiwiSchema {
  const reader = new KiwiReader(data);
  const count = reader.uint();
  const raw: Array<{ name: string; kind: KiwiKind; fields: Array<KiwiField & { id: number }> }> =
    [];
  for (let i = 0; i < count; i += 1) {
    const name = reader.string();
    const kind = KIWI_KINDS[reader.byte()];
    if (!kind) throw new KiwiFormatError(`Definition ${name} has an unknown kind.`);
    const fieldCount = reader.uint();
    const fields: Array<KiwiField & { id: number }> = [];
    for (let j = 0; j < fieldCount; j += 1) {
      const fieldName = reader.string();
      const id = reader.int();
      const isArray = (reader.byte() & 1) === 1;
      const value = reader.uint();
      fields.push({ name: fieldName, type: null, isArray, value, id });
    }
    raw.push({ name, kind, fields });
  }
  return {
    definitions: raw.map((definition) => ({
      name: definition.name,
      kind: definition.kind,
      fields: definition.fields.map(({ id, ...field }) => {
        if (definition.kind === "ENUM") return field;
        if (id < 0) {
          const primitive = KIWI_PRIMITIVES[~id];
          if (!primitive) throw new KiwiFormatError(`Invalid type ${id} in ${definition.name}.`);
          return { ...field, type: primitive };
        }
        const target = raw[id];
        if (!target) throw new KiwiFormatError(`Invalid type ${id} in ${definition.name}.`);
        return { ...field, type: target.name };
      })
    }))
  };
}

interface CompiledDefinition {
  definition: KiwiDefinition;
  byValue: Map<number, KiwiField>;
  /** Fewest bytes one encoded value of this definition takes (memoized). */
  minBytes?: number;
}

/**
 * Fewest bytes one value of `type` occupies on the wire. A struct made only of
 * empty structs would decode to a tree of objects without reading a byte, so
 * the schema alone could make a tiny file expand exponentially; with every
 * value taking at least one byte, total decode work is bounded by the data.
 */
function minEncodedBytes(
  compiled: Map<string, CompiledDefinition>,
  type: string,
  visiting: string[] = []
): number {
  const entry = compiled.get(type);
  if (!entry) return 1;
  if (entry.minBytes !== undefined) return entry.minBytes;
  const { definition } = entry;
  if (definition.kind !== "STRUCT") return 1;
  if (visiting.includes(type)) throw new KiwiFormatError(`Struct ${type} contains itself.`);
  visiting.push(type);
  let total = 0;
  for (const field of definition.fields) {
    total += field.isArray ? 1 : minEncodedBytes(compiled, field.type!, visiting);
  }
  visiting.pop();
  if (total < 1) throw new KiwiFormatError(`Struct ${type} encodes to zero bytes.`);
  entry.minBytes = total;
  return total;
}

/** The next value of a primitive type; undefined when `type` names a definition of the schema. */
function readPrimitive(reader: KiwiReader, type: string): KiwiValue | undefined {
  switch (type) {
    case "bool":
      return reader.bool();
    case "byte":
      return reader.byte();
    case "int":
      return reader.int();
    case "uint":
      return reader.uint();
    case "float":
      return reader.float();
    case "string":
      return reader.string();
    case "int64":
      return reader.int64();
    case "uint64":
      return reader.uint64();
    default:
      return undefined;
  }
}

/** Decode one message of `root` (default `Message`, Figma's root type) by `schema`. */
export function decodeKiwiMessage(
  schema: KiwiSchema,
  data: Uint8Array,
  root = "Message"
): { [field: string]: KiwiValue } {
  const compiled = new Map<string, CompiledDefinition>(
    schema.definitions.map((definition) => [
      definition.name,
      {
        definition,
        byValue: new Map(definition.fields.map((field) => [field.value, field]))
      }
    ])
  );
  const reader = new KiwiReader(data);
  let cellsLeft = Math.min(MAX_CELLS, data.length * CELLS_PER_BYTE + CELL_SLACK);
  const spend = (cells: number): void => {
    cellsLeft -= cells;
    if (cellsLeft < 0) throw new KiwiBudgetError("The document holds more values than it can.");
  };

  const decodeOne = (type: string, depth: number): KiwiValue => {
    const primitive = readPrimitive(reader, type);
    if (primitive !== undefined) return primitive;
    if (depth > MAX_DEPTH) throw new KiwiFormatError("Message nesting is too deep.");
    const entry = compiled.get(type);
    if (!entry) throw new KiwiFormatError(`Unknown type ${type}.`);
    const { definition, byValue } = entry;
    if (definition.kind === "ENUM") {
      const value = reader.uint();
      // A member this schema does not name stays a number (a newer writer).
      return byValue.get(value)?.name ?? value;
    }
    spend(OBJECT_CELLS);
    const out: { [field: string]: KiwiValue } = {};
    if (definition.kind === "STRUCT") {
      minEncodedBytes(compiled, type);
      for (const field of definition.fields) out[field.name] = decodeField(field, depth);
      return out;
    }
    for (;;) {
      const id = reader.uint();
      if (id === 0) return out;
      const field = byValue.get(id);
      if (!field) throw new KiwiFormatError(`${definition.name} has no field ${id}.`);
      out[field.name] = decodeField(field, depth);
    }
  };

  const decodeField = (field: KiwiField, depth: number): KiwiValue => {
    const type = field.type!;
    spend(1);
    if (!field.isArray) return decodeOne(type, depth + 1);
    if (type === "byte") return reader.bytes();
    const length = reader.uint();
    // Every element takes at least one byte (`minEncodedBytes`): a longer count is a corrupt file.
    if (length > data.length - reader.offset) {
      throw new KiwiFormatError(`${field.name} claims more elements than the data holds.`);
    }
    spend(length);
    const values: KiwiValue[] = [];
    for (let i = 0; i < length; i += 1) values.push(decodeOne(type, depth + 1));
    return values;
  };

  if (!compiled.has(root)) throw new KiwiFormatError(`The schema has no ${root} type.`);
  const message = decodeOne(root, 0);
  if (typeof message !== "object" || message instanceof Uint8Array || Array.isArray(message)) {
    throw new KiwiFormatError(`${root} is not a message.`);
  }
  return message;
}
