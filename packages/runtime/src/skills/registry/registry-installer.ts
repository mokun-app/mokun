import { rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { installSkillPackage, type ExistingSkillIdentity } from "../skill-installer.js";
import { fetchRegistryAudits, installableRegistryGitUrl } from "./skills-sh-client.js";
import { fetchSkillFromGitUrl } from "./skill-source-fetcher.js";
import { reviewSkillPackage, withRegistryAudits } from "./skill-install-review.js";
import type { RegistryInstallProvenance, RegistryInstallResult } from "./types.js";
import { unknownErrorMessage, noteSuppressedError } from "../../utils/unknown-error.js";

const PROVENANCE_FILE = ".mokun-skill-provenance.json";

function writeProvenance(installPath: string, provenance: RegistryInstallProvenance): void {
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
  /** Discovered skills, so an id already owned elsewhere is reported as a collision. */
  existingSkills?: readonly ExistingSkillIdentity[];
}): Promise<RegistryInstallResult> {
  if (!options.acknowledgedRisks) {
    return {
      success: false,
      error: "You must acknowledge the security warning before installing a registry skill."
    };
  }

  let gitUrl: string;
  try {
    gitUrl = installableRegistryGitUrl(options.namespace, options.slug);
  } catch (error) {
    return { success: false, error: unknownErrorMessage(error) };
  }

  let cleanupDir: string | undefined;
  try {
    const fetched = await fetchSkillFromGitUrl(gitUrl, { skillSlug: options.slug });
    cleanupDir = fetched.cleanupDir;
    const audits = await fetchRegistryAudits(options.namespace, options.slug).catch(
      (error: unknown) => {
        noteSuppressedError("registry-installer.fetchRegistryAudits", error, "probe");
        return [];
      }
    );
    const review = withRegistryAudits(reviewSkillPackage(fetched.skillRoot), audits);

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

    const provenance: RegistryInstallProvenance = {
      provider: "skills.sh",
      qualifiedName: `${options.namespace}/${options.slug}`,
      gitUrl,
      installedAt: new Date().toISOString()
    };
    writeProvenance(installResult.installPath, provenance);

    return {
      success: true,
      ...(installResult.skillId ? { skillId: installResult.skillId } : {}),
      ...(installResult.skillName ? { skillName: installResult.skillName } : {}),
      installPath: installResult.installPath,
      ...(installResult.installedSkills ? { installedSkills: installResult.installedSkills } : {}),
      ...(installResult.idCollisions?.length ? { idCollisions: installResult.idCollisions } : {}),
      ...(installResult.scope ? { scope: installResult.scope } : {}),
      review,
      provenance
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
