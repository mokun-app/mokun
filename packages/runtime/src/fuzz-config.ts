/**
 * Shared run settings of the `*.fuzz.test.ts` property suites: a fixed seed so
 * CI is deterministic, a modest default run count, and two env vars for a long
 * local run (`MOKUN_FUZZ_RUNS=20000 MOKUN_FUZZ_SEED=$RANDOM npx vitest run <files>`).
 */

/** @provenance design fixed so a CI failure replays; override with MOKUN_FUZZ_SEED */
const DEFAULT_FUZZ_SEED = 20261106;

function envInt(name: string): number | undefined {
  const value = Number(process.env[name]);
  return Number.isInteger(value) && value > 0 ? value : undefined;
}

/**
 * fast-check parameters: `runs` unless `MOKUN_FUZZ_RUNS` raises it (never past
 * `cap`, for properties whose single run is already heavy), seed fixed unless
 * `MOKUN_FUZZ_SEED`.
 */
export function fuzzParams(runs = 150, cap = Infinity): { numRuns: number; seed: number } {
  return {
    numRuns: Math.min(envInt("MOKUN_FUZZ_RUNS") ?? runs, cap),
    seed: envInt("MOKUN_FUZZ_SEED") ?? DEFAULT_FUZZ_SEED
  };
}
