/**
 * Which Done-check failures did THIS run cause? Only the run's own failures
 * block; a project that was already red is reported, not held hostage.
 *
 * Only when a check fails at Done, the tree as it stood before the submit is
 * rebuilt — a git worktree mirroring the current state (the sub-agent worktree
 * owner) with this submit's checkpoint pre-images written back — and the same
 * check runs there once. Failure lines present in the run's result but not in
 * the baseline's are the run's own. No start-of-run cost; nothing when green.
 *
 * Without a baseline (no git, no checkpoint run, worktree refused) attribution
 * falls back to failure lines that name a changed file — and a failure that
 * names none fails open, per AGENTS.md "quality Done-deny fails open".
 */

import { normalizeWorkspaceRelPath } from "../../../tools/workspace-scan-utils.js";
import {
  createSubAgentWorktree,
  removeSubAgentWorktree
} from "../../sub-agent/sub-agent-worktree.js";
import type { PreRunTreeSource } from "../types.js";
import { withSandboxTempOf } from "../../../tools/shell-sandbox/index.js";
import type { VerifyBaselineRunner } from "../../../tools/project-verify-baseline.js";
import { noteSuppressedError } from "../../../utils/unknown-error.js";

const FAILURE_LINE_RE =
  /\b(?:error|errors|fail|failed|failing|failure|panicked|assert(?:ion)?(?:error)?|exception|traceback)\b|[✗×✘]|\bE\d{3,5}\b|\bTS\d{4}\b/i;
/** Lines that only count or time the run — never identify a failure. */
const SUMMARY_LINE_RE =
  /^(?:tests?|test files|suites?|duration|time|ran|passed|failed)\b[^a-z]*(?:\b(?:passed|failed|skipped|total|todo)\b[^a-z]*)*$/i;

export interface FailureAttribution {
  /** Failure lines this run introduced (empty → nothing to block on). */
  own: string[];
  /** Whether a pre-run baseline was available for the comparison. */
  baseline: boolean;
}

/** The human text of a check result: JSON results carry it in summary/output/findings. */
export function checkResultText(raw: string): string {
  try {
    const parsed: unknown = JSON.parse(raw);
    const parts: string[] = [];
    const visit = (value: unknown): void => {
      if (typeof value === "string") parts.push(value);
      else if (Array.isArray(value)) value.forEach(visit);
      else if (value && typeof value === "object") Object.values(value).forEach(visit);
    };
    visit(parsed);
    return parts.join("\n");
  } catch {
    return raw;
  }
}

/** A failure line with positions, durations, counts and absolute roots removed. */
export function normalizeFailureLine(line: string, roots: readonly string[]): string | null {
  let text = line.trim();
  if (!text || !FAILURE_LINE_RE.test(text) || SUMMARY_LINE_RE.test(text)) return null;
  for (const root of roots) {
    if (root) text = text.split(root).join("<root>");
  }
  return text
    .replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, "")
    .replace(/\(\d+,\d+\)/g, "(#)")
    .replace(/(?<![A-Za-z0-9])\d+(?:\.\d+)?(?:\s?(?:ms|s|m))?\b/g, "#")
    .replace(/\s+/g, " ");
}

/** Failure lines grouped by normalized key, keeping the original lines (with positions). */
function failureLinesByKey(text: string, roots: readonly string[]): Map<string, string[]> {
  const byKey = new Map<string, string[]>();
  for (const line of text.split(/\r?\n/)) {
    const key = normalizeFailureLine(line, roots);
    if (!key) continue;
    const lines = byKey.get(key) ?? [];
    lines.push(line.trim());
    byKey.set(key, lines);
  }
  return byKey;
}

/**
 * Failure lines in `post` beyond what `baseline` already had (multiset
 * difference on normalized lines), returned as the ORIGINAL lines so the model
 * still sees file:line positions.
 */
export function newFailureLines(
  post: string,
  baseline: string,
  roots: readonly string[]
): string[] {
  const before = failureLinesByKey(baseline, roots);
  const own: string[] = [];
  for (const [key, lines] of failureLinesByKey(post, roots)) {
    own.push(...lines.slice(before.get(key)?.length ?? 0));
  }
  return own;
}

/**
 * Fallback without a baseline: a failure is the run's own when its own block —
 * the failure line and the lines after it up to the next failure line — names a
 * file this run changed (a stack frame, an error location, a module specifier).
 * Whole-output matching would claim every pre-existing failure as soon as a
 * passing line names a changed test file. Output that names a changed file but
 * carries no failure line at all stays the run's own: nothing else explains it.
 */
export function failureLinesNamingChangedFiles(post: string, changed: readonly string[]): string[] {
  const needles = new Set<string>();
  for (const file of changed) {
    const normalized = normalizeWorkspaceRelPath(file);
    needles.add(normalized);
    needles.add(normalized.replace(/\.[^./]+$/, ""));
  }
  const names = (text: string): boolean =>
    [...needles].some((needle) => needle.length >= 3 && text.includes(needle));
  if (!names(post)) return [];
  const own: string[] = [];
  let block: { line: string; named: boolean } | null = null;
  for (const line of post.split(/\r?\n/).map((entry) => entry.trim())) {
    if (FAILURE_LINE_RE.test(line) && !SUMMARY_LINE_RE.test(line)) {
      if (block?.named) own.push(block.line);
      block = { line, named: names(line) };
    } else if (block && names(line)) {
      block.named = true;
    }
  }
  if (block?.named) own.push(block.line);
  return block === null ? [post.trim()] : own;
}

/**
 * Run `check` once on the pre-run tree. `null` when that tree cannot be built
 * (not a git workspace, no checkpoint run, refused) — the caller falls back.
 */
export async function runOnPreRunTree<T>(
  workspaceRoot: string,
  source: PreRunTreeSource | undefined,
  check: (baselineRoot: string) => Promise<T>
): Promise<{ value: T; root: string } | null> {
  if (!source) return null;
  let tree: Awaited<ReturnType<typeof createSubAgentWorktree>>;
  try {
    tree = await createSubAgentWorktree(workspaceRoot, `baseline${Date.now().toString(36)}`);
  } catch (error) {
    console.warn("[done-check-baseline] could not mirror the workspace:", error);
    return null;
  }
  if ("skipped" in tree) return null;
  try {
    const restored = source.materializeCurrentRunPreImages(tree.root);
    if (restored.skipped.length > 0) {
      console.warn("[done-check-baseline] pre-images not restored:", restored.skipped.slice(0, 5));
    }
    const value = await withSandboxTempOf(workspaceRoot, () => check(tree.root));
    return { value, root: tree.root };
  } finally {
    await removeSubAgentWorktree(tree).catch((error: unknown) => {
      console.warn("[done-check-baseline] could not remove the baseline tree:", error);
    });
  }
}

/** One check's pre-run outcome: its output there, and the worktree root its paths carry. */
type BaselineOutcome = { value: { text: string; failed: boolean }; root: string } | null;

/**
 * The pre-run tree does not change during a run, so a check's baseline is a run
 * constant: the first red result builds the worktree and reruns the check once,
 * later batches and the final tier only diff against the stored outcome.
 */
export interface BaselineMemo {
  outcomes: Map<string, Promise<BaselineOutcome>>;
}

export function createBaselineMemo(): BaselineMemo {
  return { outcomes: new Map() };
}

function memoizedBaseline(
  memo: BaselineMemo,
  key: string,
  build: () => Promise<BaselineOutcome>
): Promise<BaselineOutcome> {
  const known = memo.outcomes.get(key);
  if (known) return known;
  const pending = build();
  memo.outcomes.set(key, pending);
  // A failed build is not a baseline: the next call tries again.
  pending.catch((error: unknown) => {
    memo.outcomes.delete(key);
    noteSuppressedError("done-check-baseline.memoizedBaseline", error, "best-effort");
  });
  return pending;
}

/** The pre-run outcome of one check, memoized per run when a memo is given; null: no baseline tree. */
async function preRunOutcome(input: {
  workspaceRoot: string;
  source: PreRunTreeSource | undefined;
  rerun: (root: string) => Promise<{ text: string; failed: boolean }>;
  baseline?: { memo: BaselineMemo; key: string };
}): Promise<BaselineOutcome> {
  const build = (): Promise<BaselineOutcome> =>
    runOnPreRunTree(input.workspaceRoot, input.source, input.rerun);
  return input.baseline
    ? memoizedBaseline(input.baseline.memo, input.baseline.key, build)
    : build();
}

/** Decide which failure lines are this run's, with a baseline when one can be built. */
export async function attributeFailure(input: {
  workspaceRoot: string;
  source: PreRunTreeSource | undefined;
  changedFiles: readonly string[];
  postText: string;
  /** Re-runs the same check in another root. */
  rerun: (root: string) => Promise<{ text: string; failed: boolean }>;
  /** Reuse the baseline of an identical check (same `key`) already taken this run. */
  baseline?: { memo: BaselineMemo; key: string };
}): Promise<FailureAttribution> {
  const baseline = await preRunOutcome(input);
  if (baseline) {
    // Green before this run: every failure now is the run's own, whatever its wording.
    if (!baseline.value.failed) {
      const lines = [...failureLinesByKey(input.postText, [input.workspaceRoot]).values()].flat();
      return {
        own: lines.length > 0 ? lines : ["the check passed before this run and fails now"],
        baseline: true
      };
    }
    return {
      own: newFailureLines(input.postText, baseline.value.text, [
        input.workspaceRoot,
        baseline.root
      ]),
      baseline: true
    };
  }
  return {
    own: failureLinesNamingChangedFiles(input.postText, input.changedFiles),
    baseline: false
  };
}

/** What the attribution callback needs from the orchestrator or a post-effect context. */
export interface AttributionHost {
  workspaceRoot: string;
  preRunTree?: PreRunTreeSource | undefined;
}

/**
 * The auto-verify attribution callback (`runHarnessAutoVerification`
 * `attributeFailure`, every milestone): same baseline, same rule as the
 * proportional gate. `scope` names what the check was aimed at, so a check
 * scoped to the changed files is not compared with a baseline taken for other
 * files; with a `baselineMemo` the baseline happens once
 * per run.
 */
export function finalTierFailureAttributor(
  host: AttributionHost,
  changedFiles: readonly string[],
  baselineMemo?: BaselineMemo
): (
  check: string,
  raw: string,
  rerun: (root: string) => Promise<string>,
  scope?: string
) => Promise<string[]> {
  return async (check, raw, rerun, scope = "") => {
    const attribution = await attributeFailure({
      workspaceRoot: host.workspaceRoot,
      source: host.preRunTree,
      changedFiles,
      postText: checkResultText(raw),
      ...(baselineMemo ? { baseline: { memo: baselineMemo, key: `${check}\u0000${scope}` } } : {}),
      rerun: async (root) => {
        const baseline = await rerun(root);
        const failed = (() => {
          try {
            return (JSON.parse(baseline) as { success?: unknown }).success !== true;
          } catch (error) {
            noteSuppressedError("done-check-baseline.rerun", error, "probe");
            return true;
          }
        })();
        return { text: checkResultText(baseline), failed };
      }
    });
    return attribution.own;
  };
}

/**
 * Whether a failing check's output adds nothing to the same check's output on
 * the pre-run tree. Failure lines decide when the output has any; an output
 * that names none (a JSON audit report) must match the baseline's whole text.
 */
export function sameFailureAsBaseline(
  post: string,
  baseline: string,
  roots: readonly string[]
): boolean {
  if (failureLinesByKey(post, roots).size > 0)
    return newFailureLines(post, baseline, roots).length === 0;
  const flat = (text: string): string =>
    roots
      .reduce((out, root) => (root ? out.split(root).join("<root>") : out), text)
      .replace(/\s+/g, " ")
      .trim();
  return flat(post) === flat(baseline);
}

/**
 * The baseline of a whole `workspace_verify_project` run: the same verification
 * on the pre-run tree, once per `scope` (the options it was called with) and
 * run. `null` when that tree cannot be built or the rerun throws — the caller
 * reports failures as found.
 */
export function verifyBaselineRunner(
  host: AttributionHost,
  memo: BaselineMemo
): VerifyBaselineRunner {
  return async (rerun, scope) => {
    try {
      const outcome = await preRunOutcome({
        workspaceRoot: host.workspaceRoot,
        source: host.preRunTree,
        baseline: { memo, key: `workspace_verify_project\u0000${scope}` },
        rerun: async (root) => {
          const raw = await rerun(root);
          return { text: raw, failed: !verdictSucceeded(raw) };
        }
      });
      return outcome ? { raw: outcome.value.text, root: outcome.root } : null;
    } catch (error) {
      noteSuppressedError("done-check-baseline.verifyBaselineRunner", error, "best-effort");
      return null;
    }
  };
}

function verdictSucceeded(raw: string): boolean {
  try {
    return (JSON.parse(raw) as { success?: unknown }).success === true;
  } catch (error) {
    noteSuppressedError("done-check-baseline.verdictSucceeded", error, "probe");
    return false;
  }
}
