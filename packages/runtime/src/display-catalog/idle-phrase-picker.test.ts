/**
 * `contracts/idle-phrase-picker.json`: the reference implementation of the
 * clients' idle-phrase picker. The runtime picks no phrase itself.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const contract = JSON.parse(
  readFileSync(new URL("../../../../contracts/idle-phrase-picker.json", import.meta.url), "utf8")
) as {
  cycleSeconds: number;
  multiplier: number;
  increment: number;
  seeds: Record<string, number>;
  topicSeeds: Record<string, number>;
  vectors: { seed: number; epochSecond: number; poolSize: number; index: number }[];
};

function phraseIndex(seed: number, epochSecond: number, poolSize: number): number {
  if (poolSize <= 0) return 0;
  const bucket = Math.floor(epochSecond / contract.cycleSeconds);
  const sum = (Math.imul(bucket, contract.multiplier) + Math.imul(seed, contract.increment)) | 0;
  return (sum & 0x7fffffff) % poolSize;
}

/** The same value without any 32-bit shortcut. */
function exactPhraseIndex(seed: number, epochSecond: number, poolSize: number): number {
  const bucket = BigInt(Math.floor(epochSecond / contract.cycleSeconds));
  const sum = bucket * BigInt(contract.multiplier) + BigInt(seed) * BigInt(contract.increment);
  return Number(BigInt.asUintN(31, sum) % BigInt(poolSize));
}

function topicSeed(topic: string): number {
  return [...topic].reduce(
    (partial, char) => (Math.imul(partial, 31) + char.codePointAt(0)!) & 0x7fffffff,
    17
  );
}

describe("idle phrase picker", () => {
  it("gives every golden row, as exact integer arithmetic does", () => {
    expect(contract.vectors.length).toBeGreaterThanOrEqual(12);
    for (const { seed, epochSecond, poolSize, index } of contract.vectors) {
      expect(phraseIndex(seed, epochSecond, poolSize)).toBe(index);
      expect(exactPhraseIndex(seed, epochSecond, poolSize)).toBe(index);
    }
  });

  it("holds one phrase for a whole cycle and answers 0 for an empty pool", () => {
    const at = (second: number) => phraseIndex(contract.seeds.chat!, second, 89);
    expect(new Set([0, 1, 2, 3, 4].map(at)).size).toBe(1);
    expect(at(5)).not.toBe(at(4));
    expect(phraseIndex(contract.seeds.chat!, 5, 0)).toBe(0);
  });

  it("seeds a topic pool from its topic word", () => {
    for (const [topic, seed] of Object.entries(contract.topicSeeds)) {
      expect(topicSeed(topic)).toBe(seed);
    }
  });
});
