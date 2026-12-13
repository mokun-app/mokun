import { randomBytes } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

import { writeFileAtomic } from "../utils/atomic-write.js";
import { readPlainWorkspaceFile } from "../tools/workspace-write/harness-fs.js";
import { withStatusOnRolesInFiles } from "./design-on-roles.js";
import { withSystemMarkerInFiles } from "./design-system-marker.js";
import { PROJECT_DESIGN_SYSTEM_DIR, PROJECT_DESIGN_SYSTEM_FILE } from "./design-pack.js";
import { parseDesignTokens, renderDesignTokensCss } from "./design-system-tokens.js";
import { parseTokens, TOKENS_FILE } from "./design-system-compose.js";
import { refreshDesignSystemPageCopies } from "./design-system-page-copy.js";
import { readDirectory } from "./design-system-source-read.js";
import type { ReadDesignSystem } from "./design-system-import.js";
import { MAX_DESIGN_SYSTEM_FILE_BYTES } from "./project-design-system.js";

/** Replace `<projectRoot>/design-system/` with `files` (removed when empty). */
function replaceFilesDir(projectRoot: string, files: Map<string, Uint8Array>): void {
  const target = path.join(projectRoot, PROJECT_DESIGN_SYSTEM_DIR);
  if (files.size === 0) {
    rmSync(target, { recursive: true, force: true });
    return;
  }
  const staging = path.join(
    projectRoot,
    `.${PROJECT_DESIGN_SYSTEM_DIR}-${process.pid}-${randomBytes(4).toString("hex")}`
  );
  try {
    for (const [rel, bytes] of files) {
      const abs = path.join(staging, ...rel.split("/"));
      mkdirSync(path.dirname(abs), { recursive: true });
      writeFileSync(abs, bytes);
    }
    // The old folder moves aside, not away, until the new one is in place:
    // a crash between the two renames keeps the previous design system.
    const aside = `${staging}.old`;
    const hadOld = existsSync(target);
    if (hadOld) renameSync(target, aside);
    try {
      renameSync(staging, target);
    } catch (error) {
      if (hadOld) renameSync(aside, target);
      throw error;
    }
    if (hadOld) rmSync(aside, { recursive: true, force: true });
  } finally {
    if (existsSync(staging)) rmSync(staging, { recursive: true, force: true });
  }
}

const TOKENS_STYLESHEET = "tokens.css";

/**
 * A system whose tokens exist only as `tokens.json` also gets the stylesheet
 * a page links (`tokens.css`, every token as a custom property) — never over
 * one the system brings itself (a Figma import writes its own).
 */
export function withTokensStylesheet(files: Map<string, Uint8Array>): Map<string, Uint8Array> {
  if (files.has(TOKENS_STYLESHEET) || !files.has(TOKENS_FILE)) return files;
  const css = renderDesignTokensCss(parseDesignTokens(parseTokens(files.get(TOKENS_FILE))));
  if (!css) return files;
  return new Map([...files, [TOKENS_STYLESHEET, new TextEncoder().encode(css)]]);
}

/**
 * Write a design system into `root`: `DESIGN.md` plus `design-system/`. It
 * replaces the earlier `DESIGN.md` and imported files there — writing is the
 * user's explicit "use this one". Every system reaches a page through this
 * write (a library entry, a project, a pack system), so its stylesheets get
 * the status on-roles and the system marker here (`withStatusOnRolesInFiles`,
 * `withSystemMarkerInFiles`). Pages of the root's
 * chats that link the system take its new files next to them
 * (`refreshDesignSystemPageCopies`).
 */
export function writeDesignSystem(
  system: Pick<ReadDesignSystem, "markdown" | "files">,
  root: string
): void {
  mkdirSync(root, { recursive: true });
  replaceFilesDir(
    root,
    withSystemMarkerInFiles(withStatusOnRolesInFiles(withTokensStylesheet(system.files)))
  );
  writeFileAtomic(path.join(root, PROJECT_DESIGN_SYSTEM_FILE), system.markdown);
  refreshDesignSystemPageCopies(root);
}

/** Copy a written design system (`DESIGN.md` + `design-system/`) from one root to another. */
export function copyDesignSystem(fromRoot: string, toRoot: string): boolean {
  const design = readPlainWorkspaceFile(
    fromRoot,
    PROJECT_DESIGN_SYSTEM_FILE,
    MAX_DESIGN_SYSTEM_FILE_BYTES
  );
  if (!design.ok) return false;
  const filesDir = path.join(fromRoot, PROJECT_DESIGN_SYSTEM_DIR);
  const files = lstatSync(filesDir, { throwIfNoEntry: false })?.isDirectory()
    ? readDirectory(filesDir)
    : new Map<string, Uint8Array>();
  writeDesignSystem({ markdown: design.text, files }, toRoot);
  return true;
}
