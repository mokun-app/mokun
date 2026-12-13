/**
 * Minimal protobuf wire-format reader for SCIP indexes.
 *
 * Only the fields navigation needs are decoded; everything else is skipped by
 * wire type, which is what makes a hand-rolled reader safe here — an unknown or
 * future field costs a skip, not a parse error.
 *
 * Hand-rolled rather than pulling in a protobuf runtime because this decoder is
 * ~150 lines of pure JS with no native component. The bundler strips non-arm64
 * native binaries and hoists optional deps by hand (see AGENTS.md); a codegen'd
 * protobuf dependency would put cross-file navigation behind that machinery for
 * no benefit at this size.
 *
 * Schema reference: https://github.com/sourcegraph/scip/blob/main/scip.proto
 */

/** `Occurrence.symbol_roles` bit flags. */
export const SCIP_ROLE_DEFINITION = 0x1;
export const SCIP_ROLE_IMPORT = 0x2;

export interface ScipOccurrence {
  /** [startLine, startChar, endLine, endChar], all 0-based. */
  range: number[];
  symbol: string;
  symbolRoles: number;
}

export interface ScipDocument {
  relativePath: string;
  occurrences: ScipOccurrence[];
}

export interface ScipIndex {
  projectRoot: string;
  documents: ScipDocument[];
}

const WIRE_VARINT = 0;
const WIRE_64BIT = 1;
const WIRE_LENGTH_DELIMITED = 2;
const WIRE_32BIT = 5; // @provenance external protobuf wire type

class Reader {
  private offset = 0;

  constructor(private readonly buf: Uint8Array) {}

  get done(): boolean {
    return this.offset >= this.buf.length;
  }

  varint(): number {
    let result = 0;
    let shift = 0;
    while (this.offset < this.buf.length) {
      const byte = this.buf[this.offset++]!;
      // Beyond 2^53 JS integers lose precision, but no SCIP field this decoder
      // reads (line numbers, role bitmasks, enum tags) comes close.
      result += (byte & 0x7f) * 2 ** shift;
      if ((byte & 0x80) === 0) return result;
      shift += 7;
      if (shift > 63) throw new Error("scip: varint overflow");
    }
    throw new Error("scip: truncated varint");
  }

  bytes(): Uint8Array {
    const length = this.varint();
    const end = this.offset + length;
    if (end > this.buf.length) throw new Error("scip: truncated length-delimited field");
    const slice = this.buf.subarray(this.offset, end);
    this.offset = end;
    return slice;
  }

  string(): string {
    return new TextDecoder().decode(this.bytes());
  }

  skip(wireType: number): void {
    switch (wireType) {
      case WIRE_VARINT:
        this.varint();
        return;
      case WIRE_64BIT:
        this.offset += 8;
        return;
      case WIRE_LENGTH_DELIMITED:
        this.bytes();
        return;
      case WIRE_32BIT:
        this.offset += 4;
        return;
      default:
        throw new Error(`scip: unsupported wire type ${wireType}`);
    }
  }
}

/** `repeated int32` is emitted packed by every SCIP producer, but both forms are legal. */
function readPackedInt32(reader: Reader, wireType: number, into: number[]): void {
  if (wireType !== WIRE_LENGTH_DELIMITED) {
    into.push(reader.varint());
    return;
  }
  const packed = new Reader(reader.bytes());
  while (!packed.done) into.push(packed.varint());
}

function parseOccurrence(buf: Uint8Array): ScipOccurrence {
  const reader = new Reader(buf);
  const occurrence: ScipOccurrence = { range: [], symbol: "", symbolRoles: 0 };
  while (!reader.done) {
    const tag = reader.varint();
    const field = tag >>> 3;
    const wireType = tag & 0x7;
    switch (field) {
      case 1:
        readPackedInt32(reader, wireType, occurrence.range);
        break;
      case 2:
        occurrence.symbol = reader.string();
        break;
      case 3:
        occurrence.symbolRoles = reader.varint();
        break;
      default:
        reader.skip(wireType);
    }
  }
  return occurrence;
}

function parseDocument(buf: Uint8Array): ScipDocument {
  const reader = new Reader(buf);
  const doc: ScipDocument = { relativePath: "", occurrences: [] };
  while (!reader.done) {
    const tag = reader.varint();
    const field = tag >>> 3;
    const wireType = tag & 0x7;
    switch (field) {
      case 1:
        doc.relativePath = reader.string();
        break;
      case 2:
        doc.occurrences.push(parseOccurrence(reader.bytes()));
        break;
      default:
        reader.skip(wireType);
    }
  }
  return doc;
}

function parseMetadata(buf: Uint8Array): string {
  const reader = new Reader(buf);
  let projectRoot = "";
  while (!reader.done) {
    const tag = reader.varint();
    const field = tag >>> 3;
    const wireType = tag & 0x7;
    if (field === 3) projectRoot = reader.string();
    else reader.skip(wireType);
  }
  return projectRoot;
}

export function parseScipIndex(buf: Uint8Array): ScipIndex {
  const reader = new Reader(buf);
  const index: ScipIndex = { projectRoot: "", documents: [] };
  while (!reader.done) {
    const tag = reader.varint();
    const field = tag >>> 3;
    const wireType = tag & 0x7;
    switch (field) {
      case 1:
        index.projectRoot = parseMetadata(reader.bytes());
        break;
      case 2:
        index.documents.push(parseDocument(reader.bytes()));
        break;
      default:
        reader.skip(wireType);
    }
  }
  return index;
}

/**
 * Normalize a SCIP range to `[startLine, startChar, endLine, endChar]`.
 *
 * The encoder drops the end line when a range stays on one line, so a
 * three-element range is not malformed — it is the common case.
 */
export function normalizeRange(range: readonly number[]): [number, number, number, number] {
  if (range.length >= 4) return [range[0]!, range[1]!, range[2]!, range[3]!];
  if (range.length === 3) return [range[0]!, range[1]!, range[0]!, range[2]!];
  return [range[0] ?? 0, range[1] ?? 0, range[0] ?? 0, range[1] ?? 0];
}

/**
 * The identifier a SCIP symbol string ends in.
 *
 * Symbols look like ``scip-typescript npm pkg 1.0 src/`foo.ts`/Bar#baz().``. The
 * trailing descriptor carries the name plus a suffix marking its kind: `#` type,
 * `().` method, `.` term, `!` macro, `/` namespace, `(x)` parameter, `[T]` type
 * parameter.
 *
 * Only the kinds a model actually searches for by name are returned. Namespace
 * descriptors would otherwise yield the file-extension fragment (``src/`lib.ts`/``
 * → "ts") and parameters would register every `n` and `options` in the codebase
 * as a navigable symbol — both are pure noise in the name index.
 */
export function scipSymbolName(symbol: string): string {
  if (!symbol || symbol.startsWith("local ")) return "";
  const last = symbol[symbol.length - 1];
  if (last === "/" || last === ")" || last === "]") return "";

  const backtick = symbol.lastIndexOf("`");
  const descriptors = backtick >= 0 ? symbol.slice(backtick + 1) : symbol;
  // Drop a method's `()` / `(+1)` disambiguator, keeping its terminator.
  const trimmed = descriptors.replace(/\([^)]*\)([.#:!])?$/, "$1");
  return trimmed.match(/([A-Za-z_$][A-Za-z0-9_$]*)[.#:!]?$/)?.[1] ?? "";
}
