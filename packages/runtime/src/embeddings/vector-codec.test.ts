import { describe, expect, it } from "vitest";

import {
  decodeFloat16Vector,
  decodeInt8Vector,
  decodeVector,
  dequantizeInt8,
  dotFloatInt8,
  encodeFloat16Vector,
  encodeInt8Vector,
  encodeVector,
  quantizeInt8
} from "./vector-codec.js";

/** Deterministic unit vector with Gaussian-ish components (sum of uniforms), so a test needs no shared random state. */
function unitVector(dimensions: number, seed: number): Float32Array {
  let state = seed >>> 0 || 1;
  const next = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
  const out = new Float32Array(dimensions);
  let norm = 0;
  for (let i = 0; i < dimensions; i++) {
    out[i] = next() + next() + next() + next() - 2;
    norm += out[i]! * out[i]!;
  }
  for (let i = 0; i < dimensions; i++) out[i] = out[i]! / Math.sqrt(norm);
  return out;
}

function halfRoundTrip(value: number): number {
  return decodeFloat16Vector(encodeFloat16Vector([value]))![0]!;
}

describe("vector codec", () => {
  it("stores the Float32 of each double, little-endian, four bytes per dimension", () => {
    const vector = [0.1, -1 / 3, 123456.789012345, 0];
    const blob = encodeVector(vector);
    expect(blob.byteLength).toBe(16);
    expect(Array.from(decodeVector(blob)!)).toEqual(Array.from(Float32Array.from(vector)));
  });

  it("views aligned bytes without copying and copies unaligned ones", () => {
    const blob = encodeVector([1, 2, 3]);
    expect(decodeVector(blob)!.buffer).toBe(blob.buffer);

    const shifted = new Uint8Array(13);
    shifted.set(blob, 1);
    const view = shifted.subarray(1);
    const decoded = decodeVector(view)!;
    expect(Array.from(decoded)).toEqual([1, 2, 3]);
    expect(decoded.buffer).not.toBe(shifted.buffer);
  });

  it("rejects an empty or truncated blob", () => {
    expect(decodeVector(new Uint8Array(0))).toBeNull();
    expect(decodeVector(new Uint8Array(7))).toBeNull();
  });
});

describe("int8 codec", () => {
  it("keeps every component within half a quantization step", () => {
    for (const seed of [1, 2, 3]) {
      const vector = unitVector(768, seed);
      const { codes, scale } = quantizeInt8(vector);
      const restored = dequantizeInt8(codes, scale);
      expect(scale).toBeCloseTo(Math.max(...vector.map(Math.abs)) / 127, 6);
      for (let i = 0; i < vector.length; i++) {
        expect(Math.abs(vector[i]! - restored[i]!)).toBeLessThanOrEqual((scale / 2) * (1 + 1e-6));
      }
    }
  });

  it("maps the extreme component to ±127 and is odd-symmetric", () => {
    const vector = [0.5, -0.5, 0.3, -0.125, 0];
    const { codes } = quantizeInt8(vector);
    expect(Array.from(codes)).toEqual([127, -127, 76, -32, 0]);
    const negated = quantizeInt8(vector.map((v) => -v)).codes;
    expect(Array.from(negated)).toEqual(Array.from(codes).map((c) => (c === 0 ? 0 : -c)));
  });

  it("rounds halves away from zero", () => {
    const { codes, scale } = quantizeInt8([127, 0.5, -0.5, 1.5, -1.5]);
    expect(scale).toBe(1);
    expect(Array.from(codes)).toEqual([127, 1, -1, 2, -2]);
  });

  it("turns a zero or non-finite vector into zeros with scale 0", () => {
    for (const vector of [
      [0, 0, 0],
      [0, Number.NaN, 0.5],
      [Number.POSITIVE_INFINITY, 1]
    ]) {
      const { codes, scale } = quantizeInt8(vector);
      expect(scale).toBe(0);
      expect(Array.from(codes)).toEqual(vector.map(() => 0));
    }
    expect(Array.from(dequantizeInt8(new Int8Array(3), 0))).toEqual([0, 0, 0]);
  });

  it("survives very large and very small magnitudes", () => {
    const big = quantizeInt8([3e38, -3e38, 1e38]);
    expect(Array.from(big.codes)).toEqual([127, -127, 42]);
    expect(Number.isFinite(big.scale)).toBe(true);
    const tiny = quantizeInt8([1e-30, -4e-31]);
    expect(Array.from(tiny.codes)).toEqual([127, -51]);
  });

  it("lays the blob out as a little-endian Float32 scale and one byte per dimension", () => {
    const blob = encodeInt8Vector([0.5, -0.3, 0]);
    expect(blob.byteLength).toBe(4 + 3);
    expect(new DataView(blob.buffer).getFloat32(0, true)).toBe(Math.fround(0.5 / 127));
    expect(Array.from(new Int8Array(blob.buffer, 4, 3))).toEqual([127, -76, 0]);
    expect(encodeInt8Vector(unitVector(768, 9)).byteLength).toBe(772);
  });

  it("decodes a blob to the quantized form, also from an unaligned view", () => {
    const vector = unitVector(32, 5);
    const blob = encodeInt8Vector(vector);
    const direct = quantizeInt8(vector);
    const decoded = decodeInt8Vector(blob)!;
    expect(decoded.scale).toBe(direct.scale);
    expect(Array.from(decoded.codes)).toEqual(Array.from(direct.codes));

    const shifted = new Uint8Array(blob.byteLength + 3);
    shifted.set(blob, 3);
    const viewed = decodeInt8Vector(shifted.subarray(3))!;
    expect(viewed.scale).toBe(direct.scale);
    expect(Array.from(viewed.codes)).toEqual(Array.from(direct.codes));
  });

  it("rejects a blob without codes", () => {
    expect(decodeInt8Vector(new Uint8Array(0))).toBeNull();
    expect(decodeInt8Vector(new Uint8Array(4))).toBeNull();
  });

  it("scores a Float32 query against codes like the dequantized vector does", () => {
    const query = unitVector(768, 11);
    const doc = quantizeInt8(unitVector(768, 12));
    const restored = dequantizeInt8(doc.codes, doc.scale);
    let expected = 0;
    for (let i = 0; i < query.length; i++) expected += query[i]! * restored[i]!;
    expect(dotFloatInt8(query, doc.codes, doc.scale)).toBeCloseTo(expected, 5);

    const packed = new Int8Array(768 * 2);
    packed.set(doc.codes, 768);
    expect(dotFloatInt8(query, packed, doc.scale, 768)).toBe(
      dotFloatInt8(query, doc.codes, doc.scale)
    );
  });

  it("changes a cosine by less than the step noise allows", () => {
    const a = unitVector(768, 21);
    const b = unitVector(768, 22);
    const exact = a.reduce((sum, v, i) => sum + v * b[i]!, 0);
    const { codes, scale } = quantizeInt8(b);
    expect(Math.abs(dotFloatInt8(a, codes, scale) - exact)).toBeLessThan(2e-3);
  });
});

describe("float16 codec", () => {
  it("stores two bytes per dimension, little-endian", () => {
    const blob = encodeFloat16Vector([1, -2, 0.5]);
    expect(blob.byteLength).toBe(6);
    expect(Array.from(blob)).toEqual([0x00, 0x3c, 0x00, 0xc0, 0x00, 0x38]);
    expect(Array.from(decodeFloat16Vector(blob)!)).toEqual([1, -2, 0.5]);
  });

  it("reproduces every finite and infinite half exactly", () => {
    const mismatches: number[] = [];
    for (let bits = 0; bits < 0x10000; bits++) {
      const blob = new Uint8Array([bits & 0xff, bits >>> 8]);
      const value = decodeFloat16Vector(blob)![0]!;
      const again = encodeFloat16Vector([value]);
      const isNaNBits = (bits & 0x7c00) === 0x7c00 && (bits & 0x3ff) !== 0;
      const same = isNaNBits ? Number.isNaN(value) : again[0] === blob[0] && again[1] === blob[1];
      if (!same) mismatches.push(bits);
    }
    expect(mismatches).toEqual([]);
  });

  it("stays within half precision for ordinary components", () => {
    const vector = unitVector(768, 31);
    const restored = decodeFloat16Vector(encodeFloat16Vector(vector))!;
    for (let i = 0; i < vector.length; i++) {
      expect(Math.abs(restored[i]! - vector[i]!)).toBeLessThanOrEqual(
        Math.abs(vector[i]!) * 2 ** -11 + 2 ** -25
      );
    }
  });

  it("rounds ties to even", () => {
    expect(halfRoundTrip(1 + 2 ** -11)).toBe(1);
    expect(halfRoundTrip(1 + 3 * 2 ** -11)).toBe(1 + 2 ** -9);
    expect(halfRoundTrip(1 + 2 ** -11 + 2 ** -20)).toBe(1 + 2 ** -10);
  });

  it("handles the range ends", () => {
    expect(halfRoundTrip(65504)).toBe(65504);
    expect(halfRoundTrip(65519)).toBe(65504);
    expect(halfRoundTrip(65520)).toBe(Number.POSITIVE_INFINITY);
    expect(halfRoundTrip(-1e30)).toBe(Number.NEGATIVE_INFINITY);
    expect(halfRoundTrip(Number.POSITIVE_INFINITY)).toBe(Number.POSITIVE_INFINITY);
    expect(Number.isNaN(halfRoundTrip(Number.NaN))).toBe(true);
  });

  it("handles subnormals and underflow", () => {
    expect(halfRoundTrip(2 ** -24)).toBe(2 ** -24);
    expect(halfRoundTrip(2 ** -14)).toBe(2 ** -14);
    expect(halfRoundTrip(3 * 2 ** -25)).toBe(2 ** -23);
    expect(halfRoundTrip(2 ** -25)).toBe(0);
    expect(halfRoundTrip(2 ** -25 + 2 ** -40)).toBe(2 ** -24);
    expect(halfRoundTrip(1e-30)).toBe(0);
    expect(Object.is(halfRoundTrip(-1e-30), -0)).toBe(true);
    expect(Object.is(halfRoundTrip(-0), -0)).toBe(true);
  });

  it("rejects an empty or odd-length blob", () => {
    expect(decodeFloat16Vector(new Uint8Array(0))).toBeNull();
    expect(decodeFloat16Vector(new Uint8Array(3))).toBeNull();
  });
});
