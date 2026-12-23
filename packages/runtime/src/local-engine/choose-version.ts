/** Which version of a model suits this computer: as close to the original as memory and speed allow. */

import type { GgufVersion } from "./gguf-files.js";
import { planMemory, type MemoryLine, type MemoryNeed, type MemoryPlan } from "./memory-plan.js";

/** Below this many bits per weight a model loses its way with tools.
 * @provenance prior */
export const LEAST_BITS = 4;
/** Above this a version grows and nobody notices the difference.
 * @provenance prior */
const MOST_BITS = 6;
/** A conversation long enough that a better version is worth more than a longer one.
 * @provenance design */
const ROOMY_CONTEXT_TOKENS = 65_536;
/** Tokens per second from which waiting for an agent that thinks first is bearable.
 * @provenance design */
const QUICK_TOKENS_PER_SECOND = 20;
/** @provenance derived */
const BYTES_PER_MIB = 1024 * 1024;

export interface Machine {
  budgetMiB: number;
  /** Bytes per second; undefined where memory is no limit to speed. */
  memorySpeed?: number | undefined;
}

export interface Judgement {
  plan: MemoryPlan;
  tokensPerSecond?: number;
  /** Fast enough to work with. */
  quick: boolean;
}

export interface VersionChoice extends Judgement {
  version: GgufVersion;
}

/** Versions worth offering unasked, the best one first. */
export function sensibleVersions(versions: readonly GgufVersion[]): GgufVersion[] {
  return versions
    .filter(({ bits }) => bits !== undefined && bits >= LEAST_BITS && bits <= MOST_BITS)
    .sort((a, b) => b.size - a.size);
}

/** Whether tokens come fast when each reads that many bytes. */
export function quickEnough(readBytes: number, { memorySpeed }: Machine): boolean {
  return !memorySpeed || memorySpeed / readBytes >= QUICK_TOKENS_PER_SECOND;
}

export function judge(
  line: MemoryLine,
  machine: Machine,
  options: { trainedTokens: number; projectorBytes?: number }
): Judgement {
  const projectorMiB = Math.ceil((options.projectorBytes ?? 0) / BYTES_PER_MIB);
  const plan = planMemory(line, {
    budgetMiB: machine.budgetMiB - projectorMiB,
    trainedTokens: options.trainedTokens
  });
  const readBytes = line.readMiB * BYTES_PER_MIB;
  return {
    plan,
    quick: quickEnough(readBytes, machine),
    ...(machine.memorySpeed ? { tokensPerSecond: machine.memorySpeed / readBytes } : {})
  };
}

/** What another version of the measured model needs: weights and table grow with the file, the conversation stays. */
export function lineOfSibling(line: MemoryLine, measured: number, size: number): MemoryLine {
  const share = size / measured;
  const scaled = (need: MemoryNeed) => ({ ...need, modelMiB: Math.round(need.modelMiB * share) });
  return {
    ...line,
    short: scaled(line.short),
    long: scaled(line.long),
    tableMiB: Math.round(line.tableMiB * share),
    readMiB: Math.max(1, Math.round(line.readMiB * share))
  };
}

/**
 * The best version that leaves room for a long conversation, else the one that
 * leaves the most. A quick version goes before a better slow one.
 */
export function chooseVersion(
  versions: readonly GgufVersion[],
  judgementOf: (version: GgufVersion) => Judgement
): VersionChoice | undefined {
  const fitting = sensibleVersions(versions)
    .map((version) => ({ version, ...judgementOf(version) }))
    .filter(({ plan }) => plan.fits);
  const quick = fitting.filter((choice) => choice.quick);
  const choices = quick.length > 0 ? quick : fitting;
  return choices.find(({ plan }) => plan.contextTokens >= ROOMY_CONTEXT_TOKENS) ?? choices.at(-1);
}
