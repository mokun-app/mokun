import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";

import { unzipSync, zipSync } from "fflate";

import { decodeKiwiSchema, type KiwiSchema, type KiwiValue } from "../../fig-kiwi.js";

/**
 * Test fixture builder: a `.fig` written with the real Figma schema. It takes
 * the compressed schema chunk of a real sample (`prototyping_swaps_and_instances.fig`,
 * see LICENSE) verbatim and encodes a test document with it, so the reader is
 * exercised on the schema Figma writes — with styles, variables and modes the
 * MIT samples do not contain. The encoder is the inverse of `fig-kiwi.ts`.
 */

const here = path.dirname(fileURLToPath(import.meta.url));
export const FIG_SAMPLE_STRUCTURE = path.join(here, "structure.fig");
export const FIG_SAMPLE_MODERN = path.join(here, "prototyping_swaps_and_instances.fig");

class KiwiWriter {
  private readonly bytes: number[] = [];
  private readonly f32 = new Float32Array(1);
  private readonly i32 = new Int32Array(this.f32.buffer);

  byte(value: number) {
    this.bytes.push(value & 255);
  }
  uint(value: number) {
    let rest = value >>> 0;
    do {
      const byte = rest & 127;
      rest >>>= 7;
      this.byte(rest ? byte | 128 : byte);
    } while (rest);
  }
  int(value: number) {
    this.uint((value << 1) ^ (value >> 31));
  }
  float(value: number) {
    this.f32[0] = value;
    let bits = this.i32[0]!;
    bits = (bits >>> 23) | (bits << 9);
    if ((bits & 255) === 0) {
      this.byte(0);
      return;
    }
    this.byte(bits);
    this.byte(bits >>> 8);
    this.byte(bits >>> 16);
    this.byte(bits >>> 24);
  }
  string(value: string) {
    for (const byte of new TextEncoder().encode(value)) this.byte(byte);
    this.byte(0);
  }
  data(): Uint8Array {
    return Uint8Array.from(this.bytes);
  }
}

/** Encode `value` as a `root` message by `schema` (fields absent from `value` are omitted). */
export function encodeKiwiMessage(
  schema: KiwiSchema,
  value: KiwiValue,
  root = "Message"
): Uint8Array {
  const writer = new KiwiWriter();
  const byName = new Map(schema.definitions.map((definition) => [definition.name, definition]));
  const encode = (type: string, input: KiwiValue): void => {
    switch (type) {
      case "bool":
        return writer.byte(input ? 1 : 0);
      case "byte":
        return writer.byte(input as number);
      case "int":
        return writer.int(input as number);
      case "uint":
        return writer.uint(input as number);
      case "float":
        return writer.float(input as number);
      case "string":
        return writer.string(input as string);
    }
    const definition = byName.get(type);
    if (!definition) throw new Error(`unknown type ${type}`);
    if (definition.kind === "ENUM") {
      const member = definition.fields.find((field) => field.name === input);
      if (!member)
        throw new Error(
          `${type} has no member ${typeof input === "string" || typeof input === "number" ? String(input) : JSON.stringify(input)}`
        );
      return writer.uint(member.value);
    }
    const record = input as { [field: string]: KiwiValue };
    for (const key of Object.keys(record)) {
      if (!definition.fields.some((field) => field.name === key)) {
        throw new Error(`${type} has no field ${key}`);
      }
    }
    for (const field of definition.fields) {
      const fieldValue = record[field.name];
      if (fieldValue === undefined) {
        if (definition.kind === "STRUCT") throw new Error(`${type}.${field.name} is required`);
        continue;
      }
      if (definition.kind === "MESSAGE") writer.uint(field.value);
      if (!field.isArray) encode(field.type!, fieldValue);
      else if (field.type === "byte") {
        const bytes = fieldValue as Uint8Array;
        writer.uint(bytes.length);
        for (const byte of bytes) writer.byte(byte);
      } else {
        const list = fieldValue as KiwiValue[];
        writer.uint(list.length);
        for (const item of list) encode(field.type!, item);
      }
    }
    if (definition.kind === "MESSAGE") writer.uint(0);
  };
  encode(root, value);
  return writer.data();
}

/** The compressed schema chunk of the modern sample and its decoded schema. */
export function realFigSchema(): { chunk: Uint8Array; schema: KiwiSchema } {
  const canvas = unzipSync(new Uint8Array(readFileSync(FIG_SAMPLE_MODERN)))["canvas.fig"]!;
  const view = new DataView(canvas.buffer, canvas.byteOffset, canvas.byteLength);
  const length = view.getUint32(12, true);
  const chunk = canvas.slice(16, 16 + length);
  return { chunk, schema: decodeKiwiSchema(zlib.inflateRawSync(chunk)) };
}

const u32 = (value: number): Uint8Array => {
  const out = new Uint8Array(4);
  new DataView(out.buffer).setUint32(0, value, true);
  return out;
};

/** A bare `fig-kiwi` document holding `message` (data chunk: zstd or raw deflate). */
export function buildFigDocument(
  message: KiwiValue,
  options: { compression?: "zstd" | "deflate"; version?: number } = {}
): Uint8Array {
  const { chunk, schema } = realFigSchema();
  const data = encodeKiwiMessage(schema, message);
  const zstd = typeof zlib.zstdCompressSync === "function" ? zlib.zstdCompressSync : undefined;
  const compressed =
    options.compression === "deflate" || !zstd ? zlib.deflateRawSync(data) : zstd(data);
  const parts = [
    new TextEncoder().encode("fig-kiwi"),
    u32(options.version ?? 106),
    u32(chunk.length),
    chunk,
    u32(compressed.length),
    new Uint8Array(compressed)
  ];
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

/** The ZIP container Figma's "Save local copy" writes. */
export function buildFigZip(
  document: Uint8Array,
  extra: {
    meta?: Record<string, unknown>;
    thumbnail?: Uint8Array;
    images?: Record<string, Uint8Array>;
  }
): Uint8Array {
  const entries: Record<string, Uint8Array> = { "canvas.fig": document };
  if (extra.meta) entries["meta.json"] = new TextEncoder().encode(JSON.stringify(extra.meta));
  if (extra.thumbnail) entries["thumbnail.png"] = extra.thumbnail;
  for (const [hash, bytes] of Object.entries(extra.images ?? {})) entries[`images/${hash}`] = bytes;
  return zipSync(entries, { level: 0 });
}
