/** Which version of a model suits this computer: as close to the original as memory and speed allow. */

import type { GgufVersion } from "./gguf-files.js";
import {
  planMemory,
  totalOf,
  type MemoryBudget,
  type MemoryLine,
  type MemoryNeed,
  type MemoryPlan
} from "./memory-plan.js";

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

export interface Machine extends MemoryBudget {
  /** Bytes per second the computer's own memory is read with; undefined when it could not be measured. */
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

/** Steps of exactness a person can tell apart, in bits per weight.
 * @provenance design */
const MAIN_BITS: ReadonlySet<number> = new Set([4, 5, 6, 8]);

/** One version per step: the preferred one on its own step, else the largest; all when none is on a step. */
export function mainVersions(
  versions: readonly GgufVersion[],
  preferred?: GgufVersion
): Set<GgufVersion> {
  const byStep = new Map<number, GgufVersion>();
  for (const version of versions) {
    if (!version.bits || !MAIN_BITS.has(version.bits)) continue;
    const kept = byStep.get(version.bits);
    if (kept && kept === preferred) continue;
    if (!kept || version === preferred || version.size > kept.size) {
      byStep.set(version.bits, version);
    }
  }
  return new Set(byStep.size > 0 ? byStep.values() : versions);
}

/**
 * What is read from the computer's own memory for one token: everything where
 * a model lies there, else the part of its experts a graphics card has no
 * room for. The card's memory is many times faster and no limit.
 */
function plainReadMiB(line: MemoryLine, needMiB: number, machine: Machine): number {
  if (machine.expertRoomMiB === undefined) return line.readMiB;
  const { allMiB, readMiB } = line.experts ?? { allMiB: 0, readMiB: 0 };
  const moved = Math.min(allMiB, Math.max(0, needMiB - machine.budgetMiB));
  return moved > 0 ? (moved / allMiB) * readMiB : 0;
}

/** Whether tokens come fast when each reads that many bytes of the computer's own memory. */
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
    expertRoomMiB: machine.expertRoomMiB,
    trainedTokens: options.trainedTokens
  });
  const needMiB = totalOf(plan.need) + projectorMiB;
  const readBytes = plainReadMiB(line, needMiB, machine) * BYTES_PER_MIB;
  // Beside a card this is only part of the time a token takes, so no number is given.
  const speed = machine.expertRoomMiB === undefined ? machine.memorySpeed : undefined;
  return {
    plan,
    quick: quickEnough(readBytes, machine),
    ...(speed ? { tokensPerSecond: speed / readBytes } : {})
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
    ...(line.loadedTableMiB ? { loadedTableMiB: Math.round(line.loadedTableMiB * share) } : {}),
    readMiB: Math.max(1, Math.round(line.readMiB * share)),
    ...(line.experts
      ? {
          experts: {
            allMiB: Math.round(line.experts.allMiB * share),
            readMiB: Math.round(line.experts.readMiB * share)
          }
        }
      : {})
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
