import { realpathSync, statSync } from "node:fs";
import path from "node:path";

import { noteSuppressedError } from "../utils/unknown-error.js";
import { PROJECT_DESIGN_SYSTEM_DIR } from "./design-pack.js";
import { readOfficeTemplate, type ProjectOfficeTemplate } from "./project-office-template.js";

/**
 * The PowerPoint template a project's design system was imported from, when its
 * deck export can build on it: the catalog `office-template.json` reads and the
 * original template file it names exists inside the design-system folder. The
 * export route hands the result to the editable deck export.
 */

export interface ProjectExportTemplate {
  /** Absolute path of the original `.potx` / `.pptx`. */
  file: string;
  catalog: ProjectOfficeTemplate;
}

export function readProjectExportTemplate(projectRoot: string): ProjectExportTemplate | undefined {
  try {
    const filesDir = path.join(projectRoot, PROJECT_DESIGN_SYSTEM_DIR);
    const catalog = readOfficeTemplate(filesDir);
    if (!catalog) return undefined;
    const file = realpathSync(path.resolve(filesDir, catalog.source));
    const inside = path.relative(realpathSync(filesDir), file);
    if (inside.startsWith("..") || path.isAbsolute(inside)) return undefined;
    return statSync(file).isFile() ? { file, catalog } : undefined;
  } catch (error) {
    noteSuppressedError("project-export-template.project-export-template", error, "probe");
    return undefined;
  }
}
