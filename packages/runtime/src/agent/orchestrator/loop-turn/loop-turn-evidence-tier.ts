import { type EvidenceRequirementTier } from "../../harness-check-plan.js";
import {
  deriveChangeMagnitude,
  readCurrentLineFingerprints,
  resolveEvidenceRequirementTier
} from "../../change-magnitude.js";
import type { LineBaseline } from "../../line-fingerprint.js";
import type { SlicePlanState } from "../../workplan/slice-orchestrator.js";
import type { TaskHarnessContext } from "../../greenfield-task-detection.js";

/** The per-run facts the done-gate evidence tier is derived from. */
export interface DoneGateEvidenceTierInput {
  responseMode: "chat" | "code";
  filesModifiedThisSession: ReadonlyMap<string, string>;
  sessionFileLineBaseline: ReadonlyMap<string, LineBaseline>;
  greenfieldMode: boolean;
  slicePlanState: SlicePlanState | null;
  taskHarness: Pick<TaskHarnessContext, "qualityPassRequested">;
}

function tierFromMagnitude(
  input: DoneGateEvidenceTierInput,
  workspaceRoot: string,
  changedFiles: string[],
  currentLinesByPath?: Awaited<ReturnType<typeof readCurrentLineFingerprints>>
): EvidenceRequirementTier {
  return resolveEvidenceRequirementTier(
    deriveChangeMagnitude({
      changedFiles,
      baselineLinesByPath: Object.fromEntries(
        [...input.sessionFileLineBaseline].map(([rel, base]) => [rel, base.fingerprint])
      ),
      ...(currentLinesByPath !== undefined ? { currentLinesByPath } : {}),
      greenfieldMode: input.greenfieldMode,
      slicePlanActive: Boolean(input.slicePlanState?.slices?.length),
      qualityPassRequested: input.taskHarness.qualityPassRequested
    })
  );
}

/** Sync tier — conservative without the live lines (trivial never arms). */
export function resolveDoneGateEvidenceTierSync(
  input: DoneGateEvidenceTierInput,
  workspaceRoot: string
): EvidenceRequirementTier {
  // Chat has no change-magnitude tier. Open recovery obligations (anchor,
  // skill build) are facts owned by the recovery-obligation gate, not a tier.
  if (input.responseMode === "chat") return "none";
  return tierFromMagnitude(input, workspaceRoot, [...input.filesModifiedThisSession.keys()]);
}

/** Full tier with the live lines — use at finalize when proportionality matters. */
export async function resolveDoneGateEvidenceTier(
  input: DoneGateEvidenceTierInput,
  workspaceRoot: string
): Promise<EvidenceRequirementTier> {
  if (input.responseMode === "chat") return "none";
  const changedFiles = [...input.filesModifiedThisSession.keys()];
  const currentLinesByPath = await readCurrentLineFingerprints(workspaceRoot, changedFiles);
  return tierFromMagnitude(input, workspaceRoot, changedFiles, currentLinesByPath);
}
