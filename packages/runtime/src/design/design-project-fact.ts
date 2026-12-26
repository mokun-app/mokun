import { readFileSync, statSync } from "node:fs";
import path from "node:path";

import { PROJECT_DESIGN_SYSTEM_FILE } from "./design-pack.js";
import { chatProjectWithManifest, readDesignProjectFact } from "../tools/artifact/page-medium.js";

/**
 * Does the chat project hold a design system — a project manifest and a
 * non-empty `DESIGN.md` in its root? False on the code surface, where the
 * root is the repository and no manifest sits in it: a repository's own
 * `design-system/` folder never counts. A few stats.
 */
export function hasChatProjectDesignSystem(workspaceRoot: string): boolean {
  const root = chatProjectWithManifest(workspaceRoot);
  if (!root) return false;
  const file = path.join(root, PROJECT_DESIGN_SYSTEM_FILE);
  return (
    statSync(file, { throwIfNoEntry: false })?.isFile() === true &&
    readFileSync(file, "utf8").trim().length > 0
  );
}

/**
 * Do a design system's page rules apply to this workspace — assets copied
 * next to pages, link and kit-use reports, its theme on dashboards? A Design
 * project, or a plain chat project that holds a system.
 */
export function designSystemApplies(workspaceRoot: string): boolean {
  return readDesignProjectFact(workspaceRoot) !== null || hasChatProjectDesignSystem(workspaceRoot);
}
