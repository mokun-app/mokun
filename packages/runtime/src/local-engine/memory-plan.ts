/**
 * How much of a conversation fits beside a model. The engine's own estimator
 * states what a model needs at a given length; the memory a conversation takes
 * grows in a straight line, so two answers give every other one.
 */

export interface EngineDevice {
  /** The engine's name for it (`MTL0`, `Vulkan1`, `CUDA0`). */
  id: string;
  name: string;
  /** What the system lets programs use of it. */
  totalMiB: number;
  freeMiB: number;
}

export interface MemoryNeed {
  /** The weights. */
  modelMiB: number;
  /** The conversation. */
  contextMiB: number;
  /** Working space. */
  computeMiB: number;
}

/** What a model needs at two conversation lengths. */
export interface MemoryLine {
  shortTokens: number;
  short: MemoryNeed;
  longTokens: number;
  long: MemoryNeed;
  /** Read from the disk row by row instead of being kept in memory; no part of the needs above. */
  tableMiB: number;
  /** The same table where it is kept in memory; the needs above count it. */
  loadedTableMiB?: number;
  /** Weights read to write one token: all but a mixture's resting experts. */
  readMiB: number;
  /** A mixture's experts: they may lie in plain memory beside a graphics card. */
  experts?: {
    allMiB: number;
    /** The part that writes one token. */
    readMiB: number;
  };
}

/** The memory a model may take. */
export interface MemoryBudget {
  /** The graphics memory, or plain memory less the system's part. */
  budgetMiB: number;
  /** Plain memory for a mixture's experts; only where a graphics card has memory of its own. */
  expertRoomMiB?: number | undefined;
}

export interface MemoryPlan {
  contextTokens: number;
  /** The longest conversation within the budget; 0 when none is. */
  longestTokens: number;
  need: MemoryNeed;
  /** Whether it stays within the budget. */
  fits: boolean;
  /** What this model may take here, its experts' room in plain memory included. */
  budgetMiB: number;
}

/**
 * Conversation length Mokun opens by itself. Its memory is taken when the model
 * loads, used or not, and a longer one is a choice the user can make.
 * @provenance design
 */
export const AUTOMATIC_CONTEXT_TOKENS = 131_072;
/** Below this a chat with tools has no room to work.
 * @provenance design */
export const MIN_CONTEXT_TOKENS = 16_384;
/** Lengths are offered in steps of this.
 * @provenance design */
const CONTEXT_STEP = 4_096;

/** `  MTL0: Apple M4 Pro (53084 MiB, 53083 MiB free)` of `--list-devices`; a device without memory is none. */
export function parseDevices(output: string): EngineDevice[] {
  const lines = output.matchAll(/^\s+(\S+): (.+) \((\d+) MiB, (\d+) MiB free\)\s*$/gm);
  return [...lines].flatMap(([, id, name, total, free]) =>
    Number(total) > 0
      ? [{ id: id!, name: name!, totalMiB: Number(total), freeMiB: Number(free) }]
      : []
  );
}

/** `MTL0 4167 4716 405` per device of `llama-fit-params -fitp on`: model, context, compute in MiB, summed. */
export function parseMemoryNeed(output: string): MemoryNeed | null {
  const rows = [...output.matchAll(/^\S+ (\d+) (\d+) (\d+)\s*$/gm)];
  if (rows.length === 0) return null;
  const sum = (column: number) => rows.reduce((total, row) => total + Number(row[column]), 0);
  return { modelMiB: sum(1), contextMiB: sum(2), computeMiB: sum(3) };
}

export const totalOf = (need: MemoryNeed) => need.modelMiB + need.contextMiB + need.computeMiB;

export function needAt(line: MemoryLine, tokens: number): MemoryNeed {
  const share = (tokens - line.shortTokens) / (line.longTokens - line.shortTokens || 1);
  const at = (key: keyof MemoryNeed) =>
    Math.max(0, Math.round(line.short[key] + (line.long[key] - line.short[key]) * share));
  return { modelMiB: at("modelMiB"), contextMiB: at("contextMiB"), computeMiB: at("computeMiB") };
}

/** The longest conversation within the budget, in whole steps; 0 when not even the shortest fits. */
export function longestContext(line: MemoryLine, budgetMiB: number, ceiling: number): number {
  const fits = (tokens: number) => totalOf(needAt(line, tokens)) <= budgetMiB;
  if (fits(ceiling)) return ceiling;
  let steps = Math.floor(ceiling / CONTEXT_STEP);
  while (steps > 0 && !fits(steps * CONTEXT_STEP)) steps -= 1;
  return steps * CONTEXT_STEP;
}

/** What `line`'s model may take: as much more than the graphics memory as experts can move out of it. */
export const budgetFor = (
  { experts }: MemoryLine,
  { budgetMiB, expertRoomMiB = 0 }: MemoryBudget
): number => budgetMiB + Math.min(expertRoomMiB, experts?.allMiB ?? 0);

/** The length to open: the user's own, else as long as fits up to the automatic one. */
export function planMemory(
  line: MemoryLine,
  options: MemoryBudget & { trainedTokens: number; chosenTokens?: number | undefined }
): MemoryPlan {
  const { trainedTokens, chosenTokens } = options;
  const budgetMiB = budgetFor(line, options);
  const longestTokens = longestContext(line, budgetMiB, trainedTokens);
  const floor = Math.min(trainedTokens, MIN_CONTEXT_TOKENS);
  const automaticTokens = Math.max(floor, Math.min(longestTokens, AUTOMATIC_CONTEXT_TOKENS));
  const contextTokens = chosenTokens ? Math.min(chosenTokens, trainedTokens) : automaticTokens;
  const need = needAt(line, contextTokens);
  return { contextTokens, longestTokens, need, fits: totalOf(need) <= budgetMiB, budgetMiB };
}
