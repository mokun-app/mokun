import { cpSync, existsSync, mkdirSync, rmSync, renameSync } from "node:fs";
import path from "node:path";

import {
  listProjectArtifactPreviews,
  type ArtifactPreviewUnit
} from "../chat/chat-artifact-previews.js";
import { assertRealContainment, libraryNameFor } from "../chat/chat-files.js";
import {
  CHAT_LIBRARY_DIR,
  chatProjectLibraryRoot,
  chatSessionRoot
} from "../workspace/chat-session-layout.js";

import { PROJECT_DESIGN_SYSTEM_DIR, PROJECT_DESIGN_SYSTEM_FILE } from "../design/design-pack.js";
import { copyArtifactUnit, safeFolderName, unitFolderName } from "../chat/design-unit-copy.js";

/**
 * Hand a design to a chat project: a copy of the design's newest pages and
 * its design system in `<target>/library/<design name>/`, with the design as
 * its provenance. Never a live link — the design keeps evolving on its own,
 * and handing it off again replaces the copy. The library is the project's
 * own write area (a `project-library` grant), so the chat project's chats
 * read the handed-off design like any promoted artifact.
 */

export interface DesignLibraryCopy {
  /** Absolute path of the library entry. */
  dir: string;
  /** `library/<name>`, relative to the target project. */
  ref: string;
  /** Page folders the copy carries. */
  pages: string[];
  /** The newest design's first page inside the copy (`library/<name>/pages/…`), the one a client opens. */
  openRef: string | null;
}

/** Where `page` of `unit` lands in the copy: the unit's folder is kept, a loose page is its folder's only file. */
function copiedPageRef(libraryRef: string, unit: ArtifactPreviewUnit, page: string): string {
  const inside = page === unit.unit ? path.posix.basename(page) : page.slice(unit.unit.length + 1);
  return `${libraryRef}/pages/${unitFolderName(unit.unit)}/${inside}`;
}

export function writeDesignToLibrary(input: {
  designRoot: string;
  designProjectId: string;
  designName: string;
  folderName?: string;
  /** The chat project that takes the copy, and its root. */
  targetProjectId: string;
  targetRoot: string;
}): DesignLibraryCopy | null {
  const { designRoot, designProjectId, designName, folderName, targetProjectId, targetRoot } =
    input;
  // Newest folder of each design first; a folder name met again in an older chat is skipped.
  const units = listProjectArtifactPreviews(designRoot).units;
  if (units.length === 0) return null;

  const libraryRoot = chatProjectLibraryRoot(targetRoot);
  mkdirSync(libraryRoot, { recursive: true });
  assertRealContainment(path.resolve(targetRoot), libraryRoot);
  const { name } = libraryNameFor(
    libraryRoot,
    safeFolderName(designName),
    (lineage) => lineage?.source.kind === "design" && lineage.source.projectId === designProjectId
  );
  const libraryRef = `${CHAT_LIBRARY_DIR}/${name}`;
  const staging = path.join(libraryRoot, `.handoff-${process.pid}-${Date.now()}`);
  rmSync(staging, { recursive: true, force: true });
  const pages: string[] = [];
  try {
    for (const unit of units) {
      const folder = unitFolderName(unit.unit);
      if (pages.includes(folder)) continue;
      pages.push(folder);
      copyArtifactUnit(
        chatSessionRoot(designRoot, unit.sessionId),
        unit.unit,
        path.join(staging, "pages", folder),
        {
          finalRoot: path.join(libraryRoot, name, "pages", folder),
          source: {
            kind: "design",
            projectId: designProjectId,
            sessionId: unit.sessionId,
            ref: unit.unit,
            title: designName,
            ...(folderName ? { folderName } : {})
          },
          target: {
            kind: "library",
            projectId: targetProjectId,
            ref: `${libraryRef}/pages/${folder}`
          }
        }
      );
    }
    const designFile = path.join(designRoot, PROJECT_DESIGN_SYSTEM_FILE);
    if (existsSync(designFile)) cpSync(designFile, path.join(staging, PROJECT_DESIGN_SYSTEM_FILE));
    const systemDir = path.join(designRoot, PROJECT_DESIGN_SYSTEM_DIR);
    if (existsSync(systemDir)) {
      cpSync(systemDir, path.join(staging, PROJECT_DESIGN_SYSTEM_DIR), {
        recursive: true,
        verbatimSymlinks: true
      });
    }
    const dir = path.join(libraryRoot, name);
    rmSync(dir, { recursive: true, force: true });
    renameSync(staging, dir);
    const ref = libraryRef;
    const newest = units[0];
    const first = newest?.pages[0];
    return {
      dir,
      ref,
      pages,
      openRef: newest && first ? copiedPageRef(ref, newest, first.ref) : null
    };
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}
