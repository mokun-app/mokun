/**
 * Stored vector format: little-endian Float32, `dimensions × 4` bytes. A vector
 * is only ever compared by cosine, which Float32 holds to well beyond what a
 * ranking can tell apart; the JSON text it replaced was four times larger.
 */

export function encodeVector(vector: ArrayLike<number>): Uint8Array {
  const floats = Float32Array.from(vector);
  return new Uint8Array(floats.buffer, floats.byteOffset, floats.byteLength);
}

/** A view over the stored bytes when they are 4-aligned, a copy otherwise; null for a truncated or empty blob. */
export function decodeVector(blob: Uint8Array): Float32Array | null {
  if (blob.byteLength === 0 || blob.byteLength % Float32Array.BYTES_PER_ELEMENT !== 0) return null;
  const length = blob.byteLength / Float32Array.BYTES_PER_ELEMENT;
  if (blob.byteOffset % Float32Array.BYTES_PER_ELEMENT === 0) {
    return new Float32Array(blob.buffer, blob.byteOffset, length);
  }
  return new Float32Array(blob.slice().buffer, 0, length);
}

/**
 * Compact formats for unit-normalised vectors, whose components are bounded
 * well below 1. Int8 blob: `[float32 LE scale][dimensions × int8 code]`
 * (`4 + dimensions` bytes), a component is `code × scale`. Float16 blob:
 * `dimensions × 2` bytes, IEEE binary16 little-endian.
 */

/**
 * Largest magnitude of a signed 8-bit code.
 * @provenance external
 */
const INT8_MAX = 127;
const SCALE_BYTES = Float32Array.BYTES_PER_ELEMENT;

export interface QuantizedVector {
  codes: Int8Array;
  scale: number;
}

/**
 * Writes the symmetric codes of `vector` into `codes` and returns the scale.
 * Scale is `max|v| / 127` rounded to Float32, the precision it is stored in, so
 * the decoder reproduces what the encoder used. Rounding is to nearest with
 * halves away from zero (`Math.round` alone would break `q(-v) = -q(v)`), which
 * bounds every component's error by `scale / 2`. A vector without a finite
 * non-zero extent becomes zeros with scale 0.
 */
function quantizeInto(vector: ArrayLike<number>, codes: Int8Array): number {
  let maxAbs = 0;
  for (let i = 0; i < vector.length; i++) maxAbs = Math.max(maxAbs, Math.abs(vector[i]!));
  const scale = Math.fround(maxAbs / INT8_MAX);
  if (!(scale > 0) || !Number.isFinite(scale)) {
    codes.fill(0);
    return 0;
  }
  for (let i = 0; i < vector.length; i++) {
    const x = vector[i]! / scale;
    const magnitude = Math.min(INT8_MAX, Math.round(Math.abs(x)));
    codes[i] = x < 0 ? -magnitude : magnitude;
  }
  return scale;
}

export function quantizeInt8(vector: ArrayLike<number>): QuantizedVector {
  const codes = new Int8Array(vector.length);
  return { codes, scale: quantizeInto(vector, codes) };
}

export function dequantizeInt8(codes: Int8Array, scale: number): Float32Array {
  const out = new Float32Array(codes.length);
  for (let i = 0; i < codes.length; i++) out[i] = codes[i]! * scale;
  return out;
}

export function encodeInt8Vector(vector: ArrayLike<number>): Uint8Array {
  const blob = new Uint8Array(SCALE_BYTES + vector.length);
  const scale = quantizeInto(vector, new Int8Array(blob.buffer, SCALE_BYTES, vector.length));
  new DataView(blob.buffer).setFloat32(0, scale, true);
  return blob;
}

/** The codes are a view over the blob (no alignment needed for bytes); null for a blob without any code. */
export function decodeInt8Vector(blob: Uint8Array): QuantizedVector | null {
  if (blob.byteLength <= SCALE_BYTES) return null;
  const scale = new DataView(blob.buffer, blob.byteOffset, SCALE_BYTES).getFloat32(0, true);
  const codes = new Int8Array(
    blob.buffer,
    blob.byteOffset + SCALE_BYTES,
    blob.byteLength - SCALE_BYTES
  );
  return { codes, scale };
}

/** `query · (codes × scale)` without materialising the Float32 vector; `offset` addresses one row of a packed code matrix. */
export function dotFloatInt8(
  query: Float32Array,
  codes: Int8Array,
  scale: number,
  offset = 0
): number {
  let sum = 0;
  for (let i = 0; i < query.length; i++) sum += query[i]! * codes[offset + i]!;
  return sum * scale;
}

const bitsView = new Uint32Array(1);
const floatView = new Float32Array(bitsView.buffer);

/** Float32 → binary16 bits, round to nearest even; overflow gives infinity, tiny values flush through the subnormals to ±0. */
function toHalfBits(value: number): number {
  floatView[0] = value;
  const bits = bitsView[0]!;
  const sign = (bits >>> 16) & 0x8000;
  const exponent = (bits >>> 23) & 0xff;
  const mantissa = bits & 0x7fffff;
  if (exponent === 0xff) return sign | 0x7c00 | (mantissa ? 0x200 : 0);
  const half = exponent - 112;
  if (half >= 0x1f) return sign | 0x7c00;
  if (half <= 0) {
    if (half < -10) return sign;
    const shift = 14 - half;
    const full = mantissa | 0x800000;
    const kept = full >>> shift;
    const rest = full & ((1 << shift) - 1);
    const tie = 1 << (shift - 1);
    return sign | (rest > tie || (rest === tie && kept & 1) ? kept + 1 : kept);
  }
  const kept = (half << 10) | (mantissa >>> 13);
  const rest = mantissa & 0x1fff;
  return sign | (rest > 0x1000 || (rest === 0x1000 && kept & 1) ? kept + 1 : kept);
}

function fromHalfBits(half: number): number {
  const sign = (half & 0x8000) << 16;
  const exponent = (half >>> 10) & 0x1f;
  const mantissa = half & 0x3ff;
  if (exponent === 0) {
    const subnormal = mantissa * 2 ** -24;
    return sign ? -subnormal : subnormal;
  }
  bitsView[0] = sign | ((exponent === 0x1f ? 0xff : exponent + 112) << 23) | (mantissa << 13);
  return floatView[0]!;
}

export function encodeFloat16Vector(vector: ArrayLike<number>): Uint8Array {
  const blob = new Uint8Array(vector.length * 2);
  const view = new DataView(blob.buffer);
  for (let i = 0; i < vector.length; i++) view.setUint16(i * 2, toHalfBits(vector[i]!), true);
  return blob;
}

/** A Float32 copy of the stored halves; null for an empty or odd-length blob. */
export function decodeFloat16Vector(blob: Uint8Array): Float32Array | null {
  if (blob.byteLength === 0 || blob.byteLength % 2 !== 0) return null;
  const view = new DataView(blob.buffer, blob.byteOffset, blob.byteLength);
  const out = new Float32Array(blob.byteLength / 2);
  for (let i = 0; i < out.length; i++) out[i] = fromHalfBits(view.getUint16(i * 2, true));
  return out;
}
