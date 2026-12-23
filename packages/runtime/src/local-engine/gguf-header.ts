/**
 * Reads what a GGUF file says about its model, from its first bytes. The file
 * may come from anyone, so every length is checked against the bytes at hand
 * and nothing is allocated on the file's word; a header that lies or ends early
 * gives `null`, never a partly read one.
 */

import { open } from "node:fs/promises";

import { noteSuppressedError } from "../utils/unknown-error.js";

export interface GgufHeader {
  architecture: string;
  /** `model`, `adapter`, `mmproj`, `imatrix`, …; most models carry none. */
  type?: string;
  name?: string;
  /** Context window the model was trained for. */
  contextTokens?: number;
  /** Transformer layers: the most that can go on the graphics chip. */
  layers?: number;
  chatTemplate?: string;
  /** Hugging Face repositories these weights were made from. */
  baseModels: string[];
}

/** The metadata of a model with a large vocabulary is 6 to 16 MB; past this it is not metadata.
 * @provenance cap */
const MAX_HEADER_BYTES = 64 * 1024 * 1024;
/** First read; doubled while the header goes on.
 * @provenance design */
const FIRST_READ_BYTES = 1024 * 1024;
/** Longest text kept (chat templates reach some 20 kB).
 * @provenance cap */
const MAX_TEXT_BYTES = 1024 * 1024;

/** Value types of the format.
 * @provenance contract */
const STRING = 8;
/** @provenance contract */
const ARRAY = 9;
/** Bytes of each fixed-size value type of the format. */
const WIDTH: Readonly<Record<number, number>> = {
  0: 1,
  1: 1,
  2: 2,
  3: 2,
  4: 4,
  5: 4,
  6: 4,
  7: 1,
  10: 8,
  11: 8,
  12: 8
};

/** More bytes are needed than were given. */
class ShortHeader extends Error {}
class BadHeader extends Error {}

class Reader {
  private at = 0;
  constructor(private readonly bytes: Buffer) {}

  private take(length: number): number {
    if (length > this.bytes.length - this.at) throw new ShortHeader();
    const start = this.at;
    this.at += length;
    return start;
  }

  u32(): number {
    return this.bytes.readUInt32LE(this.take(4));
  }

  /** A count or length; one that no header could hold is a lie, not a short read. */
  length(): number {
    const value = this.bytes.readBigUInt64LE(this.take(8));
    if (value > BigInt(MAX_HEADER_BYTES)) throw new BadHeader();
    return Number(value);
  }

  text(): string {
    const length = this.length();
    const start = this.take(length);
    return this.bytes.toString("utf8", start, start + Math.min(length, MAX_TEXT_BYTES));
  }

  skip(length: number): void {
    this.take(length);
  }

  /** Text and whole numbers come back; everything else is stepped over. */
  value(type: number): string | number | undefined {
    if (type === STRING) return this.text();
    if (type === ARRAY) {
      this.array();
      return undefined;
    }
    const width = WIDTH[type];
    if (width === undefined) throw new BadHeader();
    const start = this.take(width);
    if (type === 4) return this.bytes.readUInt32LE(start);
    if (type === 10) return Number(this.bytes.readBigUInt64LE(start));
    return undefined;
  }

  private array(): void {
    const type = this.u32();
    const count = this.length();
    // Nested arrays do not occur in models; following them would let a file recurse at will.
    if (type === ARRAY) throw new BadHeader();
    if (type !== STRING) {
      const width = WIDTH[type];
      if (width === undefined) throw new BadHeader();
      this.skip(width * count);
      return;
    }
    for (let i = 0; i < count; i += 1) this.skip(this.length());
  }
}

const HUB_REPO = /^https:\/\/huggingface\.co\/([^/\s]+\/[^/\s]+)$/;

function headerFrom(values: ReadonlyMap<string, string | number>): GgufHeader | null {
  const text = (key: string) => {
    const value = values.get(key);
    return typeof value === "string" && value ? value : undefined;
  };
  const architecture = text("general.architecture");
  if (!architecture) return null;
  const count = (key: string) => {
    const value = values.get(`${architecture}.${key}`);
    return typeof value === "number" && value > 0 ? value : undefined;
  };
  const type = text("general.type");
  const name = text("general.name");
  const contextTokens = count("context_length");
  const layers = count("block_count");
  const chatTemplate = text("tokenizer.chat_template");
  const baseModels = [...values].flatMap(([key, value]) => {
    if (!/^general\.base_model\.\d+\.repo_url$/.test(key)) return [];
    const repo = HUB_REPO.exec(String(value))?.[1];
    return repo ? [repo] : [];
  });
  return {
    architecture,
    ...(type ? { type } : {}),
    ...(name ? { name } : {}),
    ...(contextTokens ? { contextTokens } : {}),
    ...(layers ? { layers } : {}),
    ...(chatTemplate ? { chatTemplate } : {}),
    baseModels
  };
}

/** The header in `bytes`; `short` when it goes on past them. */
export function parseGgufHeader(bytes: Buffer): GgufHeader | null | "short" {
  const reader = new Reader(bytes);
  try {
    if (reader.u32() !== 0x46554747) return null;
    const version = reader.u32();
    if (version < 2 || version > 3) return null;
    reader.length(); // tensors
    const entries = reader.length();
    const values = new Map<string, string | number>();
    for (let i = 0; i < entries; i += 1) {
      const key = reader.text();
      const value = reader.value(reader.u32());
      if (value !== undefined) values.set(key, value);
    }
    return headerFrom(values);
  } catch (error) {
    if (error instanceof ShortHeader) return "short";
    noteSuppressedError("gguf-header.parse", error, "probe");
    return null;
  }
}

/** Reads the header of a file, no more of it than needed. */
export async function readGgufHeader(file: string): Promise<GgufHeader | null> {
  const handle = await open(file, "r");
  try {
    const { size } = await handle.stat();
    for (let want = FIRST_READ_BYTES; ; want *= 2) {
      const length = Math.min(want, size, MAX_HEADER_BYTES);
      const bytes = Buffer.alloc(length);
      const { bytesRead } = await handle.read(bytes, 0, length, 0);
      const header = parseGgufHeader(bytes.subarray(0, bytesRead));
      if (header !== "short") return header;
      if (length < want || bytesRead < length) return null;
    }
  } finally {
    await handle.close();
  }
}
