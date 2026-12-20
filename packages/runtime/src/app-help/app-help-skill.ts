/**
 * The built-in `mokun-help` skill: Mokun's own manual as a skill package, so
 * the model answers questions about the app from the shipped docs instead of
 * guessing. Its topics are generated from `docs/` by
 * `scripts/app-help/generate-app-help.mjs`; skill discovery lists it as a
 * `builtin` skill after every user skill, so a user skill of the same id wins.
 */

import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { SKILL_FILE } from "../skills/skill-discovery-walk.js";

export const APP_HELP_SKILL_ID = "mokun-help";

/**
 * The skill folder: beside this module (the build copies it into `dist`), else
 * in the package's `src` (a `tsc -b` build copies no assets; the app bundle
 * ships the package with its `src`).
 */
export function resolveAppHelpSkillDir(): string | null {
  const moduleDir = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.join(moduleDir, APP_HELP_SKILL_ID),
    path.join(moduleDir, "..", "..", "src", "app-help", APP_HELP_SKILL_ID)
  ];
  return candidates.find((dir) => existsSync(path.join(dir, SKILL_FILE))) ?? null;
}
