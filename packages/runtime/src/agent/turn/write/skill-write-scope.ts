/**
 * Skill write scopes, judged over every path a write call touches (not just
 * the first): the parent loop and a sub-agent share this one verdict.
 */
import { extractWriteSubjectPaths } from "../../../tools/tool-effects.js";
import { parseNormalizedToolArguments } from "../../dialect/tool-arg-normalize.js";
import {
  buildSkillArtifactRefusal,
  buildSkillOffScopeDeliverableRefusal,
  buildSkillPackageWriteRefusal,
  shouldBlockSkillArtifactWrite,
  shouldBlockSkillOffScopeDeliverableWrite,
  shouldBlockSkillPackageWrite,
  type SkillWorkspacePolicy
} from "../../../skills/skill-workspace-policy.js";
import { parseToolPath } from "../tool-call/tool-call-parsing.js";
import type { PolicyRefusal } from "../../policy/steering-render.js";

export type SkillScopeGuardId =
  "skill_package_scope" | "skill_artifact_scope" | "skill_deliverable_scope";

export interface SkillWriteRefusal {
  guardId: SkillScopeGuardId;
  refusal: PolicyRefusal;
  subject: string;
}

/** The paths a write call targets: its declared write subjects, else the plain `path` argument. */
export function skillWriteSubjectPaths(toolName: string, argumentsJson: string): string[] {
  const subjects = extractWriteSubjectPaths(toolName, parseNormalizedToolArguments(argumentsJson));
  if (subjects.length > 0) return subjects;
  const fallback = parseToolPath(argumentsJson, toolName);
  return fallback ? [fallback] : [];
}

/** The first scope refusal over all paths of the call; `active` lets a caller mute a guard id. */
export function skillWriteScopeRefusal(
  toolName: string,
  argumentsJson: string,
  policy: SkillWorkspacePolicy | undefined,
  active: (guardId: SkillScopeGuardId) => boolean = () => true
): SkillWriteRefusal | undefined {
  if (!policy) return undefined;
  for (const path of skillWriteSubjectPaths(toolName, argumentsJson)) {
    if (active("skill_package_scope") && shouldBlockSkillPackageWrite(path, policy)) {
      return {
        guardId: "skill_package_scope",
        refusal: buildSkillPackageWriteRefusal(policy),
        subject: path
      };
    }
    if (active("skill_artifact_scope") && shouldBlockSkillArtifactWrite(path, policy)) {
      return {
        guardId: "skill_artifact_scope",
        refusal: buildSkillArtifactRefusal(policy),
        subject: path
      };
    }
    if (
      active("skill_deliverable_scope") &&
      shouldBlockSkillOffScopeDeliverableWrite(path, policy)
    ) {
      return {
        guardId: "skill_deliverable_scope",
        refusal: buildSkillOffScopeDeliverableRefusal(path, policy),
        subject: path
      };
    }
  }
  return undefined;
}
