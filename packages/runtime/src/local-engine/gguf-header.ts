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
  /** Those of the layers that only guess ahead; a conversion may leave them out. */
  guessLayers?: number;
  /** Numbers per token between the layers. */
  width?: number;
  chatTemplate?: string;
  /** Part of a mixture's experts that write one token. */
  expertShare?: number;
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

  /** A place in the file; those go beyond any header. */
  offset(): number {
    return Number(this.bytes.readBigUInt64LE(this.take(8)));
  }

  position(): number {
    return this.at;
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

/** What the weights in one file are used for. */
export interface GgufWeights {
  allBytes: number;
  /** In experts, of which each token asks a few. */
  expertBytes: number;
  /** In a table the engine looks up row by row and reads from the disk when it is large. */
  tableBytes: number;
}

interface GgufTensor {
  name: string;
  offset: number;
}

interface GgufScan {
  values: Map<string, string | number>;
  tensors: GgufTensor[];
  /** Bytes the header takes. */
  length: number;
}

/** Tensor names of the format: `blk.3.ffn_up_exps.weight` and `per_layer_token_embd.weight`. */
const EXPERT_TENSOR = /_exps\b/;
const TABLE_TENSOR = /^per_layer_token_embd\b/;

/** Tensors lie one behind the other, so each ends where the next one or the file does. */
function weightsFrom({ tensors, length }: GgufScan, fileSize: number): GgufWeights {
  const ordered = [...tensors].sort((a, b) => a.offset - b.offset);
  const weights: GgufWeights = {
    allBytes: Math.max(0, fileSize - length),
    expertBytes: 0,
    tableBytes: 0
  };
  for (const [index, { name, offset }] of ordered.entries()) {
    const end = ordered[index + 1]?.offset ?? fileSize - length;
    const size = Math.max(0, end - offset);
    if (EXPERT_TENSOR.test(name)) weights.expertBytes += size;
    if (TABLE_TENSOR.test(name)) weights.tableBytes += size;
  }
  return weights;
}

function headerFrom({ values }: GgufScan): GgufHeader | null {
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
  const guessLayers = count("nextn_predict_layers");
  const width = count("embedding_length");
  const chatTemplate = text("tokenizer.chat_template");
  const experts = count("expert_count");
  const asked = count("expert_used_count");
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
    ...(guessLayers ? { guessLayers } : {}),
    ...(width ? { width } : {}),
    ...(chatTemplate ? { chatTemplate } : {}),
    ...(experts && asked ? { expertShare: Math.min(1, asked / experts) } : {}),
    baseModels
  };
}

/** What the first bytes tell, before the vocabulary that makes a header long. */
export interface GgufGlance {
  /** Of its experts only some write each token. */
  mixture: boolean;
  /** Part of the file is a table that may stay on the disk. */
  table: boolean;
}

/** Reads as far as `bytes` go; null when they are not the start of a model. */
export function glanceAtGguf(bytes: Buffer): GgufGlance | null {
  const values = new Map<string, string | number>();
  const found = scan(bytes, values);
  const header = found === null ? null : headerFrom({ values, tensors: [], length: 0 });
  if (!header) return null;
  const table = values.has(`${header.architecture}.embedding_length_per_layer_input`);
  return { mixture: (header.expertShare ?? 1) < 1, table };
}

function readTensor(reader: Reader): GgufTensor {
  const name = reader.text();
  reader.skip(8 * reader.u32()); // its dimensions
  reader.u32(); // its number format
  return { name, offset: reader.offset() };
}

/** `values` fills as far as the bytes go. */
function scan(
  bytes: Buffer,
  values = new Map<string, string | number>()
): GgufScan | null | "short" {
  const reader = new Reader(bytes);
  try {
    if (reader.u32() !== 0x46554747) return null;
    const version = reader.u32();
    if (version < 2 || version > 3) return null;
    const tensorCount = reader.length();
    const entries = reader.length();
    for (let i = 0; i < entries; i += 1) {
      const key = reader.text();
      const value = reader.value(reader.u32());
      if (value !== undefined) values.set(key, value);
    }
    const tensors: GgufTensor[] = [];
    for (let i = 0; i < tensorCount; i += 1) tensors.push(readTensor(reader));
    return { values, tensors, length: reader.position() };
  } catch (error) {
    if (error instanceof ShortHeader) return "short";
    noteSuppressedError("gguf-header.parse", error, "probe");
    return null;
  }
}

/** The header in `bytes`; `short` when it goes on past them. */
export function parseGgufHeader(bytes: Buffer): GgufHeader | null | "short" {
  const found = scan(bytes);
  return found === null || found === "short" ? found : headerFrom(found);
}

/** How long the header is; the later parts of a split model have one that names no model. */
export function ggufHeaderLength(bytes: Buffer): number | null | "short" {
  const found = scan(bytes);
  return found === null || found === "short" ? found : found.length;
}

async function readStart<T>(
  file: string,
  read: (bytes: Buffer, fileSize: number) => T | "short"
): Promise<T | null> {
  const handle = await open(file, "r");
  try {
    const { size } = await handle.stat();
    for (let want = FIRST_READ_BYTES; ; want *= 2) {
      const length = Math.min(want, size, MAX_HEADER_BYTES);
      const bytes = Buffer.alloc(length);
      const { bytesRead } = await handle.read(bytes, 0, length, 0);
      const found = read(bytes.subarray(0, bytesRead), size);
      if (found !== "short") return found;
      if (length < want || bytesRead < length) return null;
    }
  } finally {
    await handle.close();
  }
}

/** Reads the header of a file, no more of it than needed. */
export function readGgufHeader(file: string): Promise<GgufHeader | null> {
  return readStart(file, parseGgufHeader);
}

/** Reads what the weights of a file are used for; it need not be the part that names the model. */
export function readGgufWeights(file: string): Promise<GgufWeights | null> {
  return readStart(file, (bytes, fileSize) => {
    const found = scan(bytes);
    return found === null || found === "short" ? found : weightsFrom(found, fileSize);
  });
}
