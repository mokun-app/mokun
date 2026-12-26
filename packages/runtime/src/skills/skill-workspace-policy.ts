/**
 * Workspace write policy when a skill owns visual output (decks, dashboards,
 * HTML design skills). New visual deliverables go to per-chat `skill_output/`;
 * skill packages stay read-only; Mokun `artifacts/` is suppressed.
 */

import fs from "node:fs";
import path from "node:path";

import {
  buildSkillOutputWriteHint,
  isPathUnderSkillPackage,
  isSkillOutputPath,
  normalizeSkillRelPath,
  SKILL_OUTPUT_TMP_DIR,
  skillOutputRelPath
} from "./skill-output-paths.js";
import { CHAT_ARTIFACT_GROUP, CHAT_DOCUMENT_GROUP } from "../tools/chat-tool-groups.js";
import { resolveEffectiveArtifactToolName } from "../tools/artifact/artifact-actions.js";
import { skillDeclaredToolMatches } from "./skill-tool-vocabulary-declared.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import type { SkillDeniedOutput } from "./skill-output-policy.js";
import type { PolicyRefusal } from "../agent/policy/steering-render.js";

export interface SkillWorkspacePolicy {
  suppressArtifactTools: boolean;
  /** Absolute paths to active skill package roots (read-only). */
  activeSkillRoots: string[];
  /** Chat workspace root where `skill_output/` lives. */
  workspaceRoot?: string;
  /** Tools the active skills declared must not run (`disallowed-tools`). */
  disallowedTools?: readonly string[];
  /** Output kinds the active skills declared they keep under `skill_output/` (`denied_outputs`). */
  deniedOutputs?: readonly SkillDeniedOutput[];
}

export function buildSkillWorkspacePolicy(
  suppressArtifactTools: boolean,
  activeSkillRoots: string[],
  workspaceRoot?: string,
  disallowedTools: readonly string[] = [],
  deniedOutputs: readonly SkillDeniedOutput[] = []
): SkillWorkspacePolicy {
  return {
    suppressArtifactTools,
    activeSkillRoots,
    ...(workspaceRoot ? { workspaceRoot } : {}),
    ...(disallowedTools.length > 0 ? { disallowedTools: [...disallowedTools] } : {}),
    ...(deniedOutputs.length > 0 ? { deniedOutputs: [...deniedOutputs] } : {})
  };
}

/**
 * Mokun's own generated-output tools (HTML artifacts, Office renderers). While
 * a skill owns visual output they must not run. Workspace readers/writers stay
 * allowed (the skill writes `skill_output/` with them), as do read-only artifact
 * inspection and the inline widget (it also renders web image galleries).
 */
const SKILL_SUPPRESSED_OUTPUT_TOOLS: ReadonlySet<string> = new Set(
  [
    ...CHAT_ARTIFACT_GROUP,
    ...CHAT_DOCUMENT_GROUP,
    ...["create_artifact", "update_artifact", "patch_artifact", "validate_artifact"]
  ].filter((name) => !name.startsWith("workspace_") && name !== "create_inline_widget")
);

export interface SkillToolRefusal {
  guardId: "skill_artifact_scope" | "skill_disallowed_tool";
  refusal: PolicyRefusal;
}

/**
 * Call-time skill tool policy. The chat tool surface is fixed for the session,
 * so an active skill's constraints are enforced when a call happens — never by
 * removing schemas from the warm tool block. `disallowed-tools` matches through
 * `skillDeclaredToolMatches` (one canonical spelling for declared and called
 * names, legacy ↔ frontdoor on both surfaces), so a Claude or legacy spelling
 * cannot slip past as its code-mode frontdoor. `args` (the call's raw JSON or
 * parsed object) lets selector frontdoors be judged by what this call does
 * (`git status` is not a Bash-class mutation); without it they fail closed.
 */
export function resolveSkillToolRefusal(
  toolName: string,
  policy: SkillWorkspacePolicy | undefined,
  args?: Record<string, unknown> | string
): SkillToolRefusal | null {
  if (!policy) return null;
  if (
    policy.disallowedTools?.some((declared) => skillDeclaredToolMatches(declared, toolName, args))
  ) {
    return {
      guardId: "skill_disallowed_tool",
      refusal: {
        code: "skill_disallowed_tool",
        body: `\`${toolName}\` is disallowed by the active skill (disallowed-tools). Continue the skill's workflow without it.`
      }
    };
  }
  if (
    policy.suppressArtifactTools &&
    SKILL_SUPPRESSED_OUTPUT_TOOLS.has(resolveEffectiveArtifactToolName(toolName, args ?? {}))
  ) {
    return { guardId: "skill_artifact_scope", refusal: buildSkillArtifactRefusal(policy) };
  }
  return null;
}

/** Mokun-managed artifact folders — not for skill-owned deliverables. */
export function isMokunManagedArtifactPath(relPath: string): boolean {
  const norm = normalizeSkillRelPath(relPath);
  return norm === "artifacts" || norm.startsWith("artifacts/");
}

/** HTML (and XHTML) pages skills typically emit as demos / decks / mockups. */
export function isSkillVisualDeliverablePath(relPath: string): boolean {
  const norm = normalizeSkillRelPath(relPath);
  return /\.(html?|xhtml)$/i.test(norm);
}

/** Map an off-scope HTML path to a canonical skill_output target. */
export function suggestSkillOutputDeliverablePath(relPath: string): string {
  if (isSkillOutputPath(relPath)) return normalizeSkillRelPath(relPath);
  const base = path.posix.basename(normalizeSkillRelPath(relPath)) || "deliverable.html";
  return skillOutputRelPath(base);
}

function workspaceFileExists(relPath: string, workspaceRoot?: string): boolean {
  if (!workspaceRoot) return false;
  try {
    return fs.existsSync(path.join(workspaceRoot, normalizeSkillRelPath(relPath)));
  } catch (error) {
    noteSuppressedError("skill-workspace-policy.workspaceFileExists", error, "probe");
    return false;
  }
}

export function shouldBlockSkillArtifactWrite(
  relPath: string | undefined,
  policy: SkillWorkspacePolicy | undefined
): boolean {
  if (!policy?.suppressArtifactTools || !relPath) return false;
  return isMokunManagedArtifactPath(relPath);
}

export function shouldBlockSkillPackageWrite(
  relPath: string | undefined,
  policy: SkillWorkspacePolicy | undefined
): boolean {
  if (!policy?.suppressArtifactTools || !relPath) return false;
  return isPathUnderSkillPackage(relPath, policy.activeSkillRoots, policy.workspaceRoot);
}

/**
 * Block *new* HTML deliverables outside `skill_output/` while an active skill
 * declared `denied_outputs: html` (deny tier, `skill_deliverable_scope`). A skill
 * without the declaration is never refused here. Existing project files stay
 * editable so audit/fix workflows still work.
 */
export function shouldBlockSkillOffScopeDeliverableWrite(
  relPath: string | undefined,
  policy: SkillWorkspacePolicy | undefined
): boolean {
  if (!policy?.deniedOutputs?.includes("html") || !relPath) return false;
  if (!isSkillVisualDeliverablePath(relPath)) return false;
  if (isSkillOutputPath(relPath)) return false;
  if (isMokunManagedArtifactPath(relPath)) return false;
  if (isPathUnderSkillPackage(relPath, policy.activeSkillRoots, policy.workspaceRoot)) {
    return false; // package writes use the dedicated package guard
  }
  if (workspaceFileExists(relPath, policy.workspaceRoot)) return false;
  return true;
}

export function buildSkillArtifactRefusal(policy?: SkillWorkspacePolicy): PolicyRefusal {
  return {
    code: "skill_artifact_scope",
    body:
      `Mokun artifact paths are disabled while an active skill owns visual output. ` +
      `${buildSkillOutputWriteHint(policy?.workspaceRoot)} ` +
      `Write HTML deliverables under \`skill_output/\` (at the source path SKILL.md names), then run the skill's build script when the skill requires it.`
  };
}

export function buildSkillPackageWriteRefusal(policy?: SkillWorkspacePolicy): PolicyRefusal {
  const pkg = policy?.activeSkillRoots[0] ?? "<skill-package-root>";
  return {
    code: "skill_package_scope",
    body:
      `The installed skill package is read-only (${pkg}). ` +
      `${buildSkillOutputWriteHint(policy?.workspaceRoot)} ` +
      `Copy templates into \`${SKILL_OUTPUT_TMP_DIR}/\` when you need a working copy.`
  };
}

export function buildSkillOffScopeDeliverableRefusal(
  relPath: string,
  policy?: SkillWorkspacePolicy
): PolicyRefusal {
  const suggested = suggestSkillOutputDeliverablePath(relPath);
  const norm = normalizeSkillRelPath(relPath);
  const layoutNote = ` New HTML must go under \`skill_output/\` — not ad-hoc workspace folders like \`${norm}\`.`;
  return {
    code: "skill_deliverable_scope",
    body:
      `This is a WRITE guard: the file \`${norm}\` cannot be CREATED here ` +
      `because an active skill keeps its HTML under \`skill_output/\`.${layoutNote} ` +
      `To fix: write to \`${suggested}\` (or another path under \`skill_output/\`) instead. ` +
      `Note: reading skill package files with \`read_skill_file\` is always allowed — ` +
      `this block only applies to workspace_create / workspace_replace writes. ` +
      `${buildSkillOutputWriteHint(policy?.workspaceRoot)}`
  };
}
