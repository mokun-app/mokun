import { readFile } from "node:fs/promises";
import path from "node:path";

import type { TechVersion } from "./types.js";
import { normalizeVersion } from "./version-utils.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

interface PackageJsonShape {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
}

/**
 * The registered doc sources' techs that the manifest actually depends on.
 * @param trackedTech Techs that have a doc source (built-in or user-defined).
 */
export async function detectTechStack(
  workspaceRoot: string,
  trackedTech: readonly string[]
): Promise<TechVersion[]> {
  const packageJsonPath = path.join(workspaceRoot, "package.json");

  let packageJson: PackageJsonShape;
  try {
    packageJson = JSON.parse(await readFile(packageJsonPath, "utf8")) as PackageJsonShape;
  } catch (error) {
    noteSuppressedError("stack-detector.detectTechStack", error, "probe");
    return [];
  }

  const allDeps = {
    ...(packageJson.dependencies ?? {}),
    ...(packageJson.devDependencies ?? {})
  };

  const tracked = [...new Set<string>(trackedTech)];
  const detected: TechVersion[] = [];
  for (const tech of tracked) {
    const rawVersion = allDeps[tech];
    if (typeof rawVersion === "string" && rawVersion.length > 0) {
      detected.push({
        tech,
        version: normalizeVersion(rawVersion)
      });
    }
  }

  return detected;
}
