import { rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { installSkillPackage, type ExistingSkillIdentity } from "../skill-installer.js";
import { getSmitherySkill } from "./smithery-client.js";
import { fetchSkillFromGitUrl } from "./skill-source-fetcher.js";
import { reviewSkillPackage } from "./skill-install-review.js";
import type { RegistryInstallResult, RegistrySkillDetail } from "./types.js";
import { unknownErrorMessage, noteSuppressedError } from "../../utils/unknown-error.js";

const PROVENANCE_FILE = ".mokun-skill-provenance.json";

function writeProvenance(installPath: string, detail: RegistrySkillDetail): void {
  const provenance = {
    provider: detail.provider,
    qualifiedName: detail.qualifiedName,
    gitUrl: detail.gitUrl,
    installedAt: new Date().toISOString()
  };
  writeFileSync(
    path.join(installPath, PROVENANCE_FILE),
    `${JSON.stringify(provenance, null, 2)}\n`,
    "utf-8"
  );
}

export async function installSkillFromRegistry(options: {
  namespace: string;
  slug: string;
  targetRoot: string;
  scope?: "global" | "project";
  acknowledgedRisks: boolean;
  apiKey?: string;
  /** Discovered skills, so an id already owned elsewhere is reported as a collision. */
  existingSkills?: readonly ExistingSkillIdentity[];
}): Promise<RegistryInstallResult> {
  if (!options.acknowledgedRisks) {
    return {
      success: false,
      error: "You must acknowledge the security warning before installing a registry skill."
    };
  }

  let detail: RegistrySkillDetail;
  try {
    detail = await getSmitherySkill({
      namespace: options.namespace,
      slug: options.slug,
      ...(options.apiKey ? { apiKey: options.apiKey } : {})
    });
  } catch (error) {
    return {
      success: false,
      error: unknownErrorMessage(error)
    };
  }

  if (!detail.gitUrl) {
    return {
      success: false,
      error: "This skill has no public source repository and cannot be installed automatically."
    };
  }

  let cleanupDir: string | undefined;
  try {
    const fetched = await fetchSkillFromGitUrl(detail.gitUrl);
    cleanupDir = fetched.cleanupDir;
    const review = reviewSkillPackage(fetched.skillRoot);

    const installResult = await installSkillPackage({
      sourcePath: fetched.skillRoot,
      targetRoot: options.targetRoot,
      ...(options.scope ? { scope: options.scope } : {}),
      ...(options.existingSkills ? { existingSkills: options.existingSkills } : {})
    });

    if (!installResult.success || !installResult.installPath) {
      return {
        success: false,
        review,
        error: installResult.error ?? "Skill installation failed."
      };
    }

    writeProvenance(installResult.installPath, detail);

    return {
      success: true,
      ...(installResult.skillId ? { skillId: installResult.skillId } : {}),
      ...(installResult.skillName ? { skillName: installResult.skillName } : {}),
      installPath: installResult.installPath,
      ...(installResult.installedSkills ? { installedSkills: installResult.installedSkills } : {}),
      ...(installResult.idCollisions?.length ? { idCollisions: installResult.idCollisions } : {}),
      ...(installResult.scope ? { scope: installResult.scope } : {}),
      review,
      provenance: {
        provider: detail.provider,
        qualifiedName: detail.qualifiedName,
        gitUrl: detail.gitUrl,
        installedAt: new Date().toISOString()
      }
    };
  } catch (error) {
    return {
      success: false,
      error: unknownErrorMessage(error)
    };
  } finally {
    if (cleanupDir) {
      try {
        rmSync(cleanupDir, { recursive: true, force: true });
      } catch (error) {
        // best-effort temp cleanup
        noteSuppressedError("registry-installer.installSkillFromRegistry", error);
      }
    }
  }
}
