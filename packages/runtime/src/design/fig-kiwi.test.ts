import { describe, expect, it } from "vitest";

import {
  decodeKiwiMessage,
  KiwiBudgetError,
  KiwiFormatError,
  type KiwiDefinition,
  type KiwiSchema
} from "./fig-kiwi.js";

const field = (name: string, type: string, value: number, isArray = false) => ({
  name,
  type,
  isArray,
  value
});

const message = (...fields: ReturnType<typeof field>[]): KiwiDefinition => ({
  name: "Message",
  kind: "MESSAGE",
  fields
});

/** `S0{a:S1,b:S1}` … `S<depth>{...leaf}`: 2^depth leaves when the leaf encodes to nothing. */
function doublingStructs(depth: number, leafFields: ReturnType<typeof field>[]): KiwiDefinition[] {
  const definitions: KiwiDefinition[] = [];
  for (let i = 0; i < depth; i += 1) {
    definitions.push({
      name: `S${i}`,
      kind: "STRUCT",
      fields: [field("a", `S${i + 1}`, 0), field("b", `S${i + 1}`, 0)]
    });
  }
  definitions.push({ name: `S${depth}`, kind: "STRUCT", fields: leafFields });
  return definitions;
}

describe("decodeKiwiMessage", () => {
  it("rejects a struct tree that encodes to zero bytes instead of expanding it", () => {
    const schema: KiwiSchema = {
      definitions: [message(field("root", "S0", 1)), ...doublingStructs(40, [])]
    };
    const started = Date.now();
    expect(() => decodeKiwiMessage(schema, Uint8Array.from([1, 0]))).toThrow(KiwiFormatError);
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it("rejects arrays of zero-byte structs", () => {
    const schema: KiwiSchema = {
      definitions: [
        message(field("items", "Empty", 1, true)),
        { name: "Empty", kind: "STRUCT", fields: [] }
      ]
    };
    expect(() => decodeKiwiMessage(schema, Uint8Array.from([1, 1, 0]))).toThrow(/zero bytes/);
  });

  it("rejects a struct that contains itself by value", () => {
    const schema: KiwiSchema = {
      definitions: [
        message(field("root", "Loop", 1)),
        { name: "Loop", kind: "STRUCT", fields: [field("inner", "Loop", 0)] }
      ]
    };
    expect(() => decodeKiwiMessage(schema, Uint8Array.from([1, 0]))).toThrow(/contains itself/);
  });

  it("still decodes nested structs whose leaves carry data", () => {
    const schema: KiwiSchema = {
      definitions: [message(field("root", "S0", 1)), ...doublingStructs(3, [field("x", "byte", 0)])]
    };
    const data = Uint8Array.from([1, ...Array.from({ length: 8 }, (_, i) => i + 1), 0]);
    const decoded = decodeKiwiMessage(schema, data) as {
      root: { a: { a: { a: { x: number } } }; b: { b: { b: { x: number } } } };
    };
    expect(decoded.root.a.a.a.x).toBe(1);
    expect(decoded.root.b.b.b.x).toBe(8);
  });
});

describe("decoded-value budget", () => {
  const schema: KiwiSchema = {
    definitions: [
      message(field("kids", "Node", 1, true)),
      { name: "Node", kind: "MESSAGE", fields: [] }
    ]
  };
  const uint = (value: number): number[] => {
    const out: number[] = [];
    let rest = value;
    do {
      const low = rest & 127;
      rest >>>= 7;
      out.push(rest ? low | 128 : low);
    } while (rest);
    return out;
  };
  const kids = (count: number): Uint8Array =>
    Uint8Array.from([1, ...uint(count), ...new Array<number>(count).fill(0), 0]);

  it("refuses a file whose bytes each expand into an object", () => {
    expect(() => decodeKiwiMessage(schema, kids(400_000))).toThrow(KiwiBudgetError);
  });

  it("keeps a typed error a caller can catch as a format error", () => {
    expect(() => decodeKiwiMessage(schema, kids(100_000))).toThrow(KiwiFormatError);
  });

  it("decodes a message array whose elements carry data", () => {
    const filled: KiwiSchema = {
      definitions: [
        message(field("kids", "Node", 1, true)),
        { name: "Node", kind: "MESSAGE", fields: [field("a", "uint", 1), field("b", "uint", 2)] }
      ]
    };
    const count = 20_000;
    const element = [1, 7, 2, 9, 0];
    const bytes = Uint8Array.from([
      1,
      ...uint(count),
      ...Array.from({ length: count }, () => element).flat(),
      0
    ]);
    const decoded = decodeKiwiMessage(filled, bytes) as { kids: Array<{ a: number; b: number }> };
    expect(decoded.kids).toHaveLength(count);
    expect(decoded.kids[count - 1]).toEqual({ a: 7, b: 9 });
  });
});
