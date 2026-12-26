/**
 * Choosing a pack or library design system for a root: what it writes there,
 * how the record names it and why an id cannot be chosen.
 */

import fs from "node:fs";

import { designFactProblem, readDesignPackCatalog } from "../design/design-pack.js";
import {
  applyLibraryDesignSystem,
  designSystemLibraryDir,
  readDesignCatalog
} from "../design/design-system-library.js";
import { writeProjectDesignSystem } from "../design/design-pack-system-write.js";
import type { DesignProjectFact } from "../tools/artifact/design-project.js";

export interface DesignSystemRefs {
  /** Pack system id. */
  designSystem?: string;
  /** Title of a library system (copied, so removing it later changes nothing). */
  importedDesignSystem?: string;
}

/**
 * Write the chosen system into `rootPath`: a pack system stays named by its
 * id; a library system becomes the root's own copy and is named by its title.
 * An id that is neither writes nothing and names nothing.
 */
export function writeDesignSystemChoice(
  configDir: string,
  rootPath: string,
  id: string,
  options: { overwrite: boolean }
): DesignSystemRefs {
  // A new root is created on save, after its system is settled here.
  fs.mkdirSync(rootPath, { recursive: true });
  if (readDesignPackCatalog().designSystems.some((system) => system.id === id)) {
    writeProjectDesignSystem(rootPath, id, options);
    return { designSystem: id };
  }
  const title = applyLibraryDesignSystem(designSystemLibraryDir(configDir), id, rootPath);
  return title ? { importedDesignSystem: title } : {};
}

/** `fact` with its system written into `rootPath` and named the way the fact names systems. */
export function applyDesignSystemChoice(
  configDir: string,
  rootPath: string,
  fact: DesignProjectFact,
  options: { overwrite: boolean }
): DesignProjectFact {
  const id = fact.designSystem;
  if (!id) return fact;
  const { designSystem: _id, importedDesignSystem: _title, ...rest } = fact;
  return { ...rest, ...writeDesignSystemChoice(configDir, rootPath, id, options) };
}

/** The reason a design-system id cannot be chosen (pack or library), if any. */
export function designSystemProblem(configDir: string, id: string): string | null {
  return designFactProblem(
    { outputType: "auto", designSystem: id },
    readDesignCatalog(designSystemLibraryDir(configDir))
  );
}
