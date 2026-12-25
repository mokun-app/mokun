import type { WorkSlice } from "../workplan/slice-orchestrator.js";
import type { AdvisoryRunControl } from "./phases/run-control-types.js";
import { dynamicEvidenceScope } from "../policy/recovery/recovery-evidence-scope.js";
import { isMokunHarnessPath, isPathAllowedForSlice } from "../workplan/slice-orchestrator.js";
import {
  FILE_WRITE_TOOLS,
  FULL_FILE_REWRITE_TOOLS as EFFECT_FULL_REWRITE
} from "../../tools/tool-effects.js";

export const FULL_FILE_REWRITE_TOOLS = EFFECT_FULL_REWRITE;

/** Workspace file-write tools subject to slice scope (from EffectSpec registry). */
export const SLICE_WRITE_TOOLS = FILE_WRITE_TOOLS;

export interface SliceWriteViolation {
  path: string;
  /** A concrete allowed path the edit probably belongs on. */
  suggestion?: string;
}

/**
 * Single subject check for workspace tools and shell write targets.
 * Returns null when the path is in-scope (or harness / unrestricted).
 * Out-of-scope is always soft steer — runnable-before-sprawl is smoke + refs.
 */
export function evaluateSliceWriteViolation(
  relPath: string,
  activeSlice: WorkSlice
): SliceWriteViolation | null {
  if (activeSlice.allowedPatterns[0] === "*") return null;
  if (isMokunHarnessPath(relPath)) return null;
  if (isPathAllowedForSlice(relPath, activeSlice)) return null;
  const suggestion = suggestSliceAlternative(relPath, activeSlice);
  return { path: relPath, ...(suggestion ? { suggestion } : {}) };
}

/** Suggest a concrete allowed path when the model drifts to a sibling name. */
export function suggestSliceAlternative(
  relPath: string,
  activeSlice: WorkSlice
): string | undefined {
  const normalized = relPath.replace(/^\.\//, "");
  const concrete = activeSlice.allowedPatterns.filter(
    (pattern) => !/[?*[]/.test(pattern) && pattern !== "*"
  );
  if (concrete.length === 0) return undefined;

  const base = normalized.split("/").pop() ?? normalized;
  const exactBase = concrete.find((pattern) => pattern.split("/").pop() === base);
  if (exactBase) return exactBase;

  return undefined;
}

/**
 * Slice-scope steer for the paths a call touched outside the active slice —
 * an advisory, never a deny, so the model does not treat a warning like a wall
 * and tear up in-scope work. A slice that cannot be finished inside its own
 * scope is a fact about the PLAN: the advisory names that exit instead of
 * letting the model argue with the boundary from inside.
 */
export function sliceScopeAdvisory(
  violations: readonly SliceWriteViolation[],
  activeSlice: WorkSlice
): AdvisoryRunControl {
  const paths = violations.map((violation) => `\`${violation.path}\``).join(", ");
  const suggestion = violations.find((violation) => violation.suggestion)?.suggestion;
  return {
    kind: "advisory",
    family: "optimization_nudge",
    summary:
      `Observed shell workspace touches outside the active slice (${activeSlice.title}): ${paths}. ` +
      (suggestion
        ? `Prefer \`${suggestion}\` for this slice when the edit is new work.`
        : "Prefer staying on allowed paths for new work."),
    requiredNextAction:
      "put new work on an allowed path with workspace_create, or finish smoke/integration before expanding scope; " +
      "if the slice genuinely needs a file it does not allow, finish what is in scope, then call `workplan` " +
      "(`insert_slice` or `replan`) naming the file and why",
    forbiddenPatterns: ["faking the dependency from inside the slice", "stalling on it"],
    exitCondition:
      "new work stays on allowed paths; a path a verification/quality tool cited as an error is fixed first",
    evidenceScope: dynamicEvidenceScope(activeSlice.allowedPatterns)
  };
}
