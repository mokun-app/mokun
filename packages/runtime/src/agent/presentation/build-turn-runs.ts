/**
 * Retried failures and edit → check loops of one group of steps (`TurnGroup.recoveredStepIds`,
 * `TurnGroup.runs`). Clients fold them by `contracts/rail-beats.json`; this is the one place that
 * decides which failures a later step made good and which steps form a loop.
 */

import { canonicalTargetPath, displayTargetPath } from "./tool-display-target.js";
import { isPreview } from "./preview-step.js";
import type { TurnStepSnapshot } from "../../contracts/presentation-types.js";
import type { TurnGroupRun, TurnRunRound } from "../../contracts/turn-group-types.js";

/** A check the model runs on a file it just changed: the verify tools, whatever icon they carry. */
const VERIFY_TOOL = /^workspace_(verify_project|web_smoke|browser_verify|.+_(check|scan))$/;

/** A loop needs at least this many edits to be more than an edit and its check. @provenance design */
const MIN_RUN_EDITS = 2;

function inFlight(step: TurnStepSnapshot): boolean {
  return step.phase === "running" || step.phase === "pending";
}

/** A step that did or is doing its work: a preview is no edit, check, lookup or retry. */
function isLive(step: TurnStepSnapshot): boolean {
  return inFlight(step) || (step.phase === "completed" && !isPreview(step));
}

function isVerifyTool(step: TurnStepSnapshot): boolean {
  return VERIFY_TOOL.test(step.toolName?.toLowerCase() ?? "");
}

function isCheck(step: TurnStepSnapshot): boolean {
  return isLive(step) && (step.icon === "browser" || isVerifyTool(step));
}

function isLookup(step: TurnStepSnapshot): boolean {
  return isLive(step) && (step.icon === "read" || step.icon === "search") && !isVerifyTool(step);
}

function isEdit(step: TurnStepSnapshot): boolean {
  return isLive(step) && step.icon === "write";
}

function targetKey(step: TurnStepSnapshot): string | undefined {
  const path = step.targetPath?.trim();
  return path ? canonicalTargetPath(path) : undefined;
}

/** A page a check opens is not the file it checks. */
function isPageTarget(step: TurnStepSnapshot): boolean {
  return /^https?:\/\//i.test(step.targetPath ?? "");
}

function sameFile(a: TurnStepSnapshot, b: TurnStepSnapshot): boolean {
  const [left, right] = [targetKey(a), targetKey(b)];
  return left === undefined || right === undefined || left === right;
}

/** A failed read or search asks nothing of the user once any later lookup succeeded. */
function madeGoodBy(failed: TurnStepSnapshot, later: TurnStepSnapshot): boolean {
  if (later.toolName === failed.toolName) return true;
  return (failed.icon === "read" || failed.icon === "search") && isLookup(later);
}

/** Failed tool steps a later completed step of the same kind on the same file made good. */
function findRecovered(tools: readonly TurnStepSnapshot[]): Set<string> {
  const recovered = new Set<string>();
  tools.forEach((failed, index) => {
    if (failed.phase !== "failed" || !failed.toolName) return;
    const retried = tools
      .slice(index + 1)
      .some(
        (later) =>
          later.phase === "completed" &&
          !isPreview(later) &&
          madeGoodBy(failed, later) &&
          sameFile(failed, later)
      );
    if (retried) recovered.add(failed.id);
  });
  return recovered;
}

/** Whether a tool step continues the loop on `key`. */
function belongsToRun(
  step: TurnStepSnapshot,
  key: string,
  recovered: ReadonlySet<string>
): boolean {
  if (recovered.has(step.id))
    return step.icon === "write" && [undefined, key].includes(targetKey(step));
  if (isEdit(step)) return targetKey(step) === key;
  if (isCheck(step)) return isPageTarget(step) || [undefined, key].includes(targetKey(step));
  if (isLookup(step)) return [undefined, key].includes(targetKey(step));
  return false;
}

function startsRun(step: TurnStepSnapshot, recovered: ReadonlySet<string>): boolean {
  const edit = isEdit(step) || (recovered.has(step.id) && step.icon === "write");
  return edit && targetKey(step) !== undefined;
}

/** Finished thoughts inside the span and the ones right before it. */
function countThoughts(steps: readonly TurnStepSnapshot[], first: number, last: number): number {
  let thoughts = 0;
  for (let index = last - 1; index > first; index--) {
    if (steps[index]!.kind === "thinking" && steps[index]!.phase === "completed") thoughts += 1;
  }
  for (let index = first - 1; index >= 0 && steps[index]!.kind === "thinking"; index--) {
    if (steps[index]!.phase === "completed") thoughts += 1;
  }
  return thoughts;
}

function buildRound(
  members: readonly TurnStepSnapshot[],
  steps: readonly TurnStepSnapshot[],
  recovered: ReadonlySet<string>
): TurnRunRound {
  const checks = members.filter((step) => !recovered.has(step.id) && isCheck(step));
  const lastCheck = checks.at(-1);
  const bounds = [members[0]!, members.at(-1)!].map((step) => steps.indexOf(step));
  const checkMs =
    lastCheck?.startedAt !== undefined && lastCheck.completedAt !== undefined
      ? Math.max(0, lastCheck.completedAt - lastCheck.startedAt)
      : undefined;
  return {
    stepIds: members.map((step) => step.id),
    edits: members.filter((step) => !recovered.has(step.id) && isEdit(step)).length,
    lookups: members.filter((step) => !recovered.has(step.id) && isLookup(step)).length,
    checks: checks.length,
    retries: members.filter((step) => recovered.has(step.id)).length,
    thoughts: countThoughts(steps, bounds[0]!, bounds[1]!),
    checked: lastCheck?.phase === "completed",
    ...(checkMs !== undefined ? { checkMs } : {})
  };
}

/** Rounds close after a check; consecutive checks share one, and steps after the last check form an unchecked tail. */
function splitRounds(
  members: readonly TurnStepSnapshot[],
  steps: readonly TurnStepSnapshot[],
  recovered: ReadonlySet<string>
): TurnRunRound[] {
  const rounds: TurnRunRound[] = [];
  let current: TurnStepSnapshot[] = [];
  let hasCheck = false;
  for (const step of members) {
    const check = !recovered.has(step.id) && isCheck(step);
    if (hasCheck && !check) {
      rounds.push(buildRound(current, steps, recovered));
      current = [];
      hasCheck = false;
    }
    current.push(step);
    hasCheck ||= check;
  }
  if (current.length > 0) rounds.push(buildRound(current, steps, recovered));
  return rounds;
}

function buildRun(
  members: readonly TurnStepSnapshot[],
  steps: readonly TurnStepSnapshot[],
  recovered: ReadonlySet<string>
): TurnGroupRun | undefined {
  const edits = members.filter((step) => !recovered.has(step.id) && isEdit(step));
  const hasCheck = members.some((step) => !recovered.has(step.id) && isCheck(step));
  if (edits.length < MIN_RUN_EDITS || !hasCheck) return undefined;
  const first = members[0]!;
  const targetPath = first.targetPath!.trim();
  const last = edits.at(-1)!;
  return {
    id: `run_${first.id}`,
    stepIds: members.map((step) => step.id),
    targetPath,
    targetLabel: displayTargetPath(targetPath),
    title: last.title,
    ...(last.phrases?.title ? { titlePhrase: last.phrases.title } : {}),
    rounds: splitRounds(members, steps, recovered)
  };
}

export interface TurnRunsAnalysis {
  recoveredStepIds: string[];
  runs: TurnGroupRun[];
}

/** The retried failures and edit → check loops of a group's steps, in step order. */
export function buildTurnRuns(steps: readonly TurnStepSnapshot[]): TurnRunsAnalysis {
  const tools = steps.filter((step) => step.kind === "tool");
  const recovered = findRecovered(tools);
  const runs: TurnGroupRun[] = [];
  let index = 0;
  while (index < tools.length) {
    const start = tools[index]!;
    if (!startsRun(start, recovered)) {
      index += 1;
      continue;
    }
    const key = targetKey(start)!;
    let end = index;
    while (end < tools.length && belongsToRun(tools[end]!, key, recovered)) end += 1;
    const run = buildRun(tools.slice(index, end), steps, recovered);
    if (run) runs.push(run);
    index = end;
  }
  return {
    recoveredStepIds: tools.filter((step) => recovered.has(step.id)).map((s) => s.id),
    runs
  };
}
