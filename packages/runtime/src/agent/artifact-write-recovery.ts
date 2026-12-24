import { buildSkillOutputWriteHint, skillOutputRelPath } from "../skills/skill-output-paths.js";
import type { RecoveryModeState } from "./orchestrator/recovery/recovery-mode.js";
import { RECOVERY_EVIDENCE_SCOPE } from "./orchestrator/recovery/recovery-evidence-scope.js";

export type ArtifactWriteRecoveryOptions = {
  skillOwnsOutput?: boolean;
  workspaceRoot?: string;
};

/**
 * Incomplete large artifact / deck write — one RecoveryMode voice.
 * Replaces the free-form `[SYSTEM: Your previous … write did not complete]` twin.
 */
export function buildArtifactWriteRecoveryMode(
  options?: ArtifactWriteRecoveryOptions
): RecoveryModeState {
  if (options?.skillOwnsOutput) {
    const src = skillOutputRelPath("<file>");
    const hint = buildSkillOutputWriteHint(options.workspaceRoot);
    return {
      kind: "write_recovery",
      summary:
        `Previous HTML write did not complete. This skill owns visual output. ${hint} ` +
        `Write the source to \`${src}\` in parts (\`workspace_create\` then \`workspace_append\`), then run the skill's build script from the package root.`,
      requiredNextAction: "complete_write_recovery",
      exitCondition:
        "source HTML is written under skill_output and the skill build script has been run",
      forbiddenPatterns: [
        "Mokun artifacts/ paths for skill-owned visual output",
        "writing into the skill package",
        "retrying one giant single-call write"
      ],
      allowedToolFamilies: ["skill output write", "skill build"],
      suggestedTools: ["workspace_create", "workspace_append", "read_skill_file", "shell_exec"],
      evidenceScope: RECOVERY_EVIDENCE_SCOPE.guardedWriteRecovery
    };
  }
  return {
    kind: "write_recovery",
    summary:
      "Previous file write did not complete. Large markdown/HTML deliverables cannot fit in a single write call on local models — generation was cut off before the tool finished. " +
      "For files longer than ~120 lines, use workspace_create under artifacts/<folder>/file.md with ONLY the first ~80 lines, then workspace_append for each remaining section (~80-150 lines per call).",
    requiredNextAction: "complete_write_recovery",
    exitCondition:
      "the deliverable is written via workspace_create for the first chunk then workspace_append (or small replace hunks)",
    forbiddenPatterns: [
      "retrying one giant single-call write",
      "pasting the entire deliverable into one tool argument"
    ],
    allowedToolFamilies: ["workspace write", "incremental edit"],
    suggestedTools: ["workspace_create", "workspace_append"],
    evidenceScope: RECOVERY_EVIDENCE_SCOPE.guardedWriteRecovery
  };
}
