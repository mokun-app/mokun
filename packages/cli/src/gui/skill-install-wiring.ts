// ── Skill install post-processing ─────────────────────────────────────────
// The one routine every skill install path (local package, registry) runs
// after the files landed: re-discover, re-apply the skill switch, and bump the
// GUI skills version. The install lands in one project (`root`: the project the
// call named, else the focused chat's).
import {
  getProjectSkillsInstallDir,
  installSkillPackage,
  type InstallSynthesizedSkill
} from "@mokun/runtime";

import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import { skillsFor, skillTargetRoot, type SkillProjectHost } from "./skill-projects.js";

type SkillInstallContext = SkillProjectHost &
  Pick<GuiRuntimeContext, "applySkillFilter" | "bumpSkillsVersion">;

interface SkillInstallOutcome {
  success: boolean;
  idCollisions?: ReadonlyArray<{ skillId: string; installPath: string; existingPath: string }>;
}

/**
 * Every installed skill is available at once, so the install only has to make
 * discovery see it. `idCollisions` has no client that renders it: it is logged
 * and stripped from the IPC result.
 */
export function finishSkillInstall<R extends SkillInstallOutcome>(
  ctx: SkillInstallContext,
  result: R,
  root: string = skillTargetRoot(ctx)
): Omit<R, "idCollisions"> {
  const { idCollisions, ...ipcResult } = result;
  if (!result.success) return ipcResult;
  for (const collision of idCollisions ?? []) {
    console.warn(
      `[skills] Installed skill id "${collision.skillId}" (${collision.installPath}) is also claimed by ${collision.existingPath}; discovery keeps only one of them`
    );
  }
  // Clear first: discovery results are cached for 2 s and would be stale.
  ctx.skillService.clearCache();
  skillsFor(ctx, root).discover();
  ctx.applySkillFilter(root);
  ctx.bumpSkillsVersion();
  return ipcResult;
}

/**
 * `synthesize_skill`: the agent's staged package goes through the same install
 * routine as a GUI install, into this project's skill folder.
 * `root` is the project of the chat that wrote it.
 */
export function synthesizedSkillInstaller(
  ctx: SkillInstallContext,
  root: string
): InstallSynthesizedSkill {
  return async (packageDir) => {
    const skills = skillsFor(ctx, root);
    skills.discover();
    const result = await installSkillPackage({
      sourcePath: packageDir,
      targetRoot: getProjectSkillsInstallDir(root),
      scope: "project",
      existingSkills: skills.listDiscoveredIdentities()
    });
    const finished = finishSkillInstall(ctx, result, root);
    return {
      success: finished.success,
      ...(finished.skillId ? { skillId: finished.skillId } : {}),
      ...(finished.error ? { error: finished.error } : {})
    };
  };
}
