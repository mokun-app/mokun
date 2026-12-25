/**
 * Export an installed skill as a Claude-compatible `.skill` package.
 *
 * A `.skill` file is a ZIP archive whose root contains the skill *directory*
 * (e.g. `my-skill/SKILL.md`), so it round-trips cleanly through the importer
 * (`findSkillRoot`) and Claude.ai. Written in-process by the backup zip writer.
 *
 * Symlinks are archived as links, never followed, and a package
 * with a link pointing outside the skill is refused — otherwise exporting would
 * bundle the file behind the link (e.g. `notes.md -> ~/.ssh/id_rsa`).
 */

import { existsSync, mkdirSync, mkdtempSync, realpathSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { zipDirectorySync } from "../backup/zip-archive.js";
import { normalizeSkillDirName } from "../utils/skill-identity.js";
import { scanSkillPackageSymlinks } from "./skill-package-links.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";

export interface SkillExportResult {
  success: boolean;
  /** Absolute path of the written `.skill` file. */
  outputPath?: string;
  fileName?: string;
  error?: string;
}

/**
 * Zip a skill folder into a `.skill` package.
 *
 * @param sourceDir       The skill's installed directory (must contain SKILL.md).
 * @param skillName       Used to derive the folder/file name inside the archive.
 * @param destinationPath Full path to write the `.skill` file to. When omitted,
 *                        a temp file is created and its path returned.
 */
export function exportSkillPackage(options: {
  sourceDir: string;
  skillName: string;
  destinationPath?: string;
}): SkillExportResult {
  const sourceDir = path.resolve(options.sourceDir);
  if (!existsSync(path.join(sourceDir, "SKILL.md"))) {
    return { success: false, error: "Skill folder has no SKILL.md to export" };
  }

  const escaping = scanSkillPackageSymlinks(sourceDir).filter((link) => link.escapes);
  if (escaping.length > 0) {
    const listed = escaping
      .slice(0, 5)
      .map((link) => `${link.relativePath} -> ${link.target}`)
      .join(", ");
    return {
      success: false,
      error: `Refusing to export: skill contains symlinks that point outside the skill (${listed}${escaping.length > 5 ? ", …" : ""}).`
    };
  }

  const dirName = normalizeSkillDirName(options.skillName);
  const fileName = `${dirName}.skill`;

  const destinationPath = options.destinationPath
    ? path.resolve(options.destinationPath)
    : path.join(mkdtempSync(path.join(os.tmpdir(), "mokun-skill-out-")), fileName);

  try {
    mkdirSync(path.dirname(destinationPath), { recursive: true });
    // Real root (the skill folder may itself be a link); in-package links are
    // stored as links, never dereferenced.
    zipDirectorySync(realpathSync(sourceDir), destinationPath, {
      rootName: dirName,
      keepLinks: true
    });
    return { success: true, outputPath: destinationPath, fileName: path.basename(destinationPath) };
  } catch (error) {
    return { success: false, error: unknownErrorMessage(error) };
  }
}
