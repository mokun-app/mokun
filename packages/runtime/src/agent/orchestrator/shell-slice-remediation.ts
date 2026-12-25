/**
 * Post-observation remediation when shell effects land outside the active
 * slice. Pre-guards catch parseable targets; this covers opaque
 * python/node loops that still mutate the workspace.
 *
 * Slice scope is steer-only: never delete shell-authored files for being
 * "out of slice". Runnable-before-sprawl is smoke + reference coherence.
 */

import type { SlicePlanState } from "../workplan/slice-orchestrator.js";
import { getActiveSlice } from "../workplan/slice-orchestrator.js";
import {
  evaluateSliceWriteViolation,
  sliceScopeAdvisory,
  type SliceWriteViolation
} from "./slice-write-policy.js";
import type { AdvisoryRunControl } from "./phases/run-control-types.js";
import type { ShellWorkspaceEffects } from "../../tools/shell/shell-effects.js";

export interface ShellSliceRemediation {
  violations: SliceWriteViolation[];
  control?: AdvisoryRunControl;
}

/**
 * Surface a steer note when shell touches land outside the active slice.
 * Does not unlink files.
 */
export function remediateOutOfSliceShellEffects(input: {
  workspaceRoot: string;
  slicePlanState: SlicePlanState | null;
  effects: ShellWorkspaceEffects;
}): ShellSliceRemediation {
  const active = input.slicePlanState ? getActiveSlice(input.slicePlanState) : undefined;
  if (!active) return { violations: [] };

  const violations: SliceWriteViolation[] = [];
  for (const relPath of input.effects.touched) {
    const violation = evaluateSliceWriteViolation(relPath, active);
    if (violation) violations.push(violation);
  }
  if (violations.length === 0) return { violations: [] };

  return { violations, control: sliceScopeAdvisory(violations, active) };
}
