import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  CHAT_MODE_PHRASES,
  CODE_MODE_PHRASES,
  generationIdlePhrase,
  resolveGenerationStatus,
  shuffledPhraseIndex
} from "./generation-status.js";
import { uiText } from "../i18n/ui-text.js";

const contract = <T>(name: string): T =>
  JSON.parse(readFileSync(new URL(`../../../../contracts/${name}`, import.meta.url), "utf8")) as T;

const picker = contract<{
  cycleSeconds: number;
  seeds: Record<"chat" | "code", number>;
  vectors: Array<{ seed: number; epochSecond: number; poolSize: number; index: number }>;
}>("idle-phrase-picker.json");

const pools = contract<{ pools: Record<string, string[]> }>("idle-phrase-pools.json").pools;

const phrases = (pool: string): string[] =>
  Object.values(uiText(`app.domain.generation.phrases.${pool}` as never, { returnObjects: true }));

/** The catalog pools each general pool of the contract is made of, in its order. */
const GENERAL: Record<string, string[]> = {
  chatGeneral: ["chat", "creative", "communication", "math", "recipe", "travel", "health", "music"],
  codeGeneral: ["code", "design", "performance", "test", "ai"]
};

describe("idle phrase contracts", () => {
  it.each(picker.vectors)("picks index $index at $epochSecond for seed $seed", (vector) => {
    const { epochSecond, poolSize, seed, index } = vector;
    expect(shuffledPhraseIndex(epochSecond * 1000 + 999, poolSize, seed)).toBe(index);
  });

  it("holds the contract's pools, phrase for phrase", () => {
    for (const [name, expected] of Object.entries(pools)) {
      const actual = (GENERAL[name] ?? [name]).flatMap(phrases);
      expect(actual, name).toEqual(expected);
    }
    expect(CHAT_MODE_PHRASES).toEqual(phrases("chat"));
    expect(CODE_MODE_PHRASES).toEqual(phrases("code"));
  });

  it("draws the general line from the whole general pool", () => {
    for (const surface of ["chat", "code"] as const) {
      const pool = pools[`${surface}General`]!;
      for (const { epochSecond } of picker.vectors) {
        const at = epochSecond * 1000;
        const index = shuffledPhraseIndex(at, pool.length, picker.seeds[surface]);
        expect(generationIdlePhrase(at, surface)).toBe(pool[index]);
      }
    }
  });
});

describe("generation-status", () => {
  it("cycles idle phrases deterministically for a seed/time pair", () => {
    const first = generationIdlePhrase(1_700_000_000_000, "code");
    const same = generationIdlePhrase(1_700_000_000_000, "code");
    expect(first).toBe(same);
    expect(first.endsWith("…")).toBe(true);
    expect(shuffledPhraseIndex(1_700_000_000_000, 10, 19_991)).toBeGreaterThanOrEqual(0);
  });

  it("themes the idle line by the runtime's submit topic, never by the words", () => {
    const at = 1_700_000_000_000;
    expect(generationIdlePhrase(at, "code", "bug")).toBe(generationIdlePhrase(at, "chat", "bug"));
    expect(generationIdlePhrase(at, "chat", "research")).toBe(generationIdlePhrase(at, "chat"));
    const debug = new Set(
      Array.from({ length: 40 }, (_, i) => generationIdlePhrase(at + i * 5_000, "chat", "bug"))
    );
    const general = new Set(
      Array.from({ length: 40 }, (_, i) => generationIdlePhrase(at + i * 5_000, "chat"))
    );
    expect([...debug].some((phrase) => general.has(phrase))).toBe(false);
    expect([...debug].some((phrase) => /stack trace/i.test(phrase))).toBe(false);
    expect(
      [...general].some((phrase) =>
        /inference|tokens|meta-cognition|loading curiosity/i.test(phrase)
      )
    ).toBe(false);
  });

  it("resolves prefill, running call, idle, and hidden states", () => {
    expect(
      resolveGenerationStatus({
        generating: true,
        promptProgress: 0.42
      }).kind
    ).toBe("prefill");
    expect(
      resolveGenerationStatus({
        generating: true,
        runningLine: "Searching… harbour tides",
        streamingText: "answer"
      })
    ).toEqual({ kind: "activeTool", label: "Searching… harbour tides" });
    expect(
      resolveGenerationStatus({
        generating: true,
        streamingText: "answer"
      }).kind
    ).toBe("hidden");
    expect(resolveGenerationStatus({ generating: true }).kind).toBe("whimsicalIdle");
    expect(resolveGenerationStatus({ generating: false }).kind).toBe("hidden");
  });
});

describe("generation-status with a live rail header", () => {
  const base = { generating: true, surface: "chat" as const, railLine: true };
  it("leaves thinking, idle and the running call to the header", () => {
    expect(resolveGenerationStatus(base)).toEqual({ kind: "hidden" });
    expect(resolveGenerationStatus({ ...base, runningLine: "Searching…" })).toEqual({
      kind: "hidden"
    });
  });

  it("keeps provider wait, compaction and prefill beside the header", () => {
    expect(resolveGenerationStatus({ ...base, generationPhase: "waiting_provider" }).kind).toBe(
      "waitingProvider"
    );
    expect(resolveGenerationStatus({ ...base, generationPhase: "compacting" }).kind).toBe(
      "compacting"
    );
    expect(resolveGenerationStatus({ ...base, promptProgress: 0.3 }).kind).toBe("prefill");
  });

  it("keeps what a person must act on", () => {
    expect(resolveGenerationStatus({ ...base, generationPhase: "awaiting_permission" }).kind).toBe(
      "awaitingPermission"
    );
    expect(resolveGenerationStatus({ ...base, generationPhase: "awaiting_input" }).kind).toBe(
      "awaitingInput"
    );
  });

  it("shows its one idle line before any step exists", () => {
    expect(resolveGenerationStatus({ generating: true, surface: "chat" }).kind).toBe(
      "whimsicalIdle"
    );
  });
});
