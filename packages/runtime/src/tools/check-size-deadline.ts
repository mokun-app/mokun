import { findWorkspaceFiles, JS_TS_CODE_FILE_RE } from "../workspace/workspace-scan-utils.js";

/**
 * Time a whole-project check (tsc, ESLint) is expected to spend per source file
 * until the latency model has samples of its own.
 * @provenance prior
 */
const CHECK_PRIOR_MS_PER_FILE = 100;
/**
 * What a hung whole-project check may cost one verify pass, however large the project.
 * @provenance cap
 */
const SIZED_CHECK_CEILING_MS = 300_000;
/**
 * Files counted: past this the ceiling already applies.
 * @provenance derived
 */
const SIZING_FILE_LIMIT = SIZED_CHECK_CEILING_MS / CHECK_PRIOR_MS_PER_FILE;

const FILE_PATH_RE = /\.[A-Za-z0-9]+$/;

/** Source files a check will see: the named files, or the project tree when it runs on everything. */
async function countCheckTargets(
  workspaceRoot: string,
  paths: readonly string[] | undefined
): Promise<number> {
  const wholeTree = paths === undefined || paths.some((p) => p === "." || !FILE_PATH_RE.test(p));
  if (!wholeTree) return paths.length;
  return (
    await findWorkspaceFiles({
      workspaceRoot,
      limit: SIZING_FILE_LIMIT,
      filePattern: JS_TS_CODE_FILE_RE
    })
  ).length;
}

export interface SizedCheckBounds {
  priorMs: number;
  ceilingMs: number;
  /** Power-of-two size band of the check's input: durations of different sizes are not one population. */
  sizeClass: string;
}

/**
 * Smallest band: below this a check's time is dominated by process start-up.
 * @provenance design
 */
const MIN_SIZE_BAND_EXPONENT = 4;

/**
 * Deadline bounds of a check whose run time grows with the number of files it
 * sees: the call site's prior is the floor, and a larger project raises it (and
 * the ceiling with it) so a monorepo is not cut at a small-project deadline.
 * `sizeClass` keys the learned samples, so a small project's quick runs never
 * replace the estimate for a large one.
 */
export async function sizedCheckBounds(
  workspaceRoot: string,
  paths: readonly string[] | undefined,
  basePriorMs: number,
  baseCeilingMs: number
): Promise<SizedCheckBounds> {
  const files = await countCheckTargets(workspaceRoot, paths);
  const priorMs = Math.min(
    Math.max(basePriorMs, files * CHECK_PRIOR_MS_PER_FILE),
    Math.max(SIZED_CHECK_CEILING_MS, basePriorMs)
  );
  const band = Math.max(MIN_SIZE_BAND_EXPONENT, Math.ceil(Math.log2(Math.max(1, files))));
  return { priorMs, ceilingMs: Math.max(baseCeilingMs, priorMs), sizeClass: `files-${band}` };
}
