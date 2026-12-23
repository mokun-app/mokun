/** Builds small GGUF files for tests. */

type Value = string | number | string[];

const u32 = (value: number) => {
  const bytes = Buffer.alloc(4);
  bytes.writeUInt32LE(value);
  return bytes;
};
const u64 = (value: number | bigint) => {
  const bytes = Buffer.alloc(8);
  bytes.writeBigUInt64LE(BigInt(value));
  return bytes;
};
const text = (value: string) => Buffer.concat([u64(Buffer.byteLength(value)), Buffer.from(value)]);

function encoded(value: Value): Buffer {
  if (typeof value === "string") return Buffer.concat([u32(8), text(value)]);
  if (typeof value === "number") return Buffer.concat([u32(4), u32(value)]);
  return Buffer.concat([u32(9), u32(8), u64(value.length), ...value.map(text)]);
}

/** The bytes of a GGUF header with these metadata and tensors (name and place). */
export function ggufBytes(
  metadata: Record<string, Value>,
  tensors: Record<string, number> = {}
): Buffer {
  const entries = Object.entries(metadata);
  return Buffer.concat([
    Buffer.from("GGUF"),
    u32(3),
    u64(Object.keys(tensors).length),
    u64(entries.length),
    ...entries.flatMap(([key, value]) => [text(key), encoded(value)]),
    ...Object.entries(tensors).flatMap(([name, offset]) => [
      text(name),
      u32(2),
      u64(64),
      u64(32),
      u32(0),
      u64(offset)
    ])
  ]);
}
