import * as fc from "fast-check";
import { describe, expect, it } from "vitest";

import { fuzzParams } from "../../fuzz-config.js";
import { addressRangeOf, classifyHostname } from "../../utils/host-address-class.js";
import { blockedIpReason, validateFetchUrl } from "./web-search-ssrf.js";

/** Reserved IPv4 blocks (IANA special-purpose registry), written independently of the guard's table. */
const RESERVED_V4: ReadonlyArray<readonly [string, number]> = [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["224.0.0.0", 3]
];

/** Reserved IPv6 blocks as [first 128-bit value, prefix]. */
const RESERVED_V6: ReadonlyArray<readonly [bigint, number]> = [
  [0n, 128],
  [1n, 128],
  [0xfe80n << 112n, 10],
  [0xfc00n << 112n, 7],
  [0xffn << 120n, 8],
  [(0x64n << 112n) | (0xff9bn << 96n) | (1n << 80n), 48],
  [0x2001n << 112n, 32]
];

const v4ToInt = (ip: string): number => ip.split(".").reduce((n, o) => n * 256 + Number(o), 0);
const intToV4 = (n: number): string =>
  [24, 16, 8, 0].map((shift) => Math.floor(n / 2 ** shift) % 256).join(".");

/** An IPv4 address inside one reserved block. */
const reservedV4 = fc
  .tuple(fc.constantFrom(...RESERVED_V4), fc.nat({ max: 0xffffffff }))
  .map(([[base, prefix], noise]) => {
    const size = 2 ** (32 - prefix);
    return intToV4(v4ToInt(base) + (noise % size));
  });

const groupsOf = (value: bigint): number[] =>
  Array.from({ length: 8 }, (_, i) => Number((value >> BigInt((7 - i) * 16)) & 0xffffn));

const reservedV6Value = fc
  .tuple(fc.constantFrom(...RESERVED_V6), fc.bigInt({ min: 0n, max: (1n << 128n) - 1n }))
  .map(([[base, prefix], noise]) => {
    const hostBits = BigInt(128 - prefix);
    const mask = (1n << hostBits) - 1n;
    return (base & ~mask) | (noise & mask);
  });

/** Spellings of an IPv6 value: expanded, padded, upper-case, bracketed. */
function v6Spellings(value: bigint): string[] {
  const groups = groupsOf(value);
  const hex = groups.map((g) => g.toString(16));
  return [
    hex.join(":"),
    hex.join(":").toUpperCase(),
    groups.map((g) => g.toString(16).padStart(4, "0")).join(":"),
    new URL(`http://[${hex.join(":")}]/`).hostname.slice(1, -1)
  ];
}

/** An IPv4 address carried inside IPv6 by each family that embeds one. */
function embeddings(ip: string): string[] {
  const n = v4ToInt(ip);
  const hi = (n >>> 16).toString(16);
  const lo = (n & 0xffff).toString(16);
  return [
    `::ffff:${ip}`,
    `::ffff:${hi}:${lo}`,
    `0:0:0:0:0:ffff:${hi}:${lo}`,
    `::${ip}`,
    `::${hi}:${lo}`,
    `64:ff9b::${ip}`,
    `64:ff9b::${hi}:${lo}`,
    `2002:${hi}:${lo}::`,
    `2002:${hi}:${lo}::1`
  ];
}

/** The numeric spellings WHATWG URL folds back to dotted IPv4. */
function v4Spellings(ip: string): string[] {
  const o = ip.split(".").map(Number) as [number, number, number, number];
  const n = v4ToInt(ip);
  return [
    ip,
    String(n),
    `0x${n.toString(16)}`,
    o.map((x) => (x === 0 ? "0" : `0${x.toString(8)}`)).join("."),
    o.map((x) => `0x${x.toString(16)}`).join("."),
    `${o[0]}.${o[1]}.${o[2] * 256 + o[3]}`,
    `${o[0]}.${o[1] * 65536 + o[2] * 256 + o[3]}`
  ];
}

describe("reserved addresses are blocked however they are spelled", () => {
  it("blocks every IPv4 in a reserved block in each URL spelling", () => {
    fc.assert(
      fc.property(reservedV4, (ip) => {
        for (const spelling of v4Spellings(ip)) {
          const verdict = validateFetchUrl(`http://${spelling}/path`);
          expect(verdict.ok, `${spelling} (${ip})`).toBe(false);
        }
        expect(addressRangeOf(ip), ip).toBeDefined();
        expect(blockedIpReason(ip), ip).not.toBeNull();
      }),
      fuzzParams(400)
    );
  });

  it("blocks every IPv4 that is carried inside an IPv6 address", () => {
    fc.assert(
      fc.property(reservedV4, (ip) => {
        for (const spelling of embeddings(ip)) {
          expect(addressRangeOf(spelling), spelling).toBeDefined();
          expect(validateFetchUrl(`http://[${spelling}]/`).ok, spelling).toBe(false);
          expect(classifyHostname(`[${spelling}]`), spelling).not.toBe("public");
        }
      }),
      fuzzParams(300)
    );
  });

  it("blocks every IPv6 in a reserved block in each spelling", () => {
    fc.assert(
      fc.property(reservedV6Value, (value) => {
        for (const spelling of v6Spellings(value)) {
          expect(addressRangeOf(spelling), spelling).toBeDefined();
          expect(validateFetchUrl(`https://[${spelling}]:8443/x`).ok, spelling).toBe(false);
          expect(blockedIpReason(`[${spelling}]`), spelling).not.toBeNull();
        }
      }),
      fuzzParams(400)
    );
  });

  it("blocks a zone-scoped link-local address", () => {
    fc.assert(
      fc.property(
        reservedV6Value.map((v) => (0xfe80n << 112n) | (v & ((1n << 118n) - 1n))),
        fc.constantFrom("en0", "lo0", "eth0", "1"),
        (value, zone) => {
          expect(addressRangeOf(`${v6Spellings(value)[0]}%${zone}`)).toBeDefined();
        }
      ),
      fuzzParams(100)
    );
  });

  it("never throws on arbitrary text and never calls a non-http scheme fine", () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 60 }), fc.webUrl(), (text, url) => {
        expect(() => validateFetchUrl(text)).not.toThrow();
        expect(() => blockedIpReason(text)).not.toThrow();
        expect(() => addressRangeOf(text)).not.toThrow();
        expect(validateFetchUrl(`ftp://${url.replace(/^https?:\/\//, "")}`).ok).toBe(false);
        expect(validateFetchUrl(`file:///${text}`).ok).toBe(false);
      }),
      fuzzParams(300)
    );
  });

  it("lets a public address through", () => {
    fc.assert(
      fc.property(
        fc.constantFrom("93.184.216.", "8.8.8.", "1.1.1.", "151.101.1.", "20.50.0."),
        fc.integer({ min: 1, max: 254 }),
        (prefix, last) => {
          expect(validateFetchUrl(`https://${prefix}${last}/`).ok).toBe(true);
        }
      ),
      fuzzParams(60)
    );
  });
});
