/**
 * One catalog, four scopes: what this chat created, its skill output, what
 * the user uploaded, and the project library every chat of the project shares.
 */

import {
  isAbsoluteLocalPath,
  isChatFileRef,
  type ArtifactCategory,
  type ArtifactEntry
} from "./artifact-catalog.js";

/** The listing's group; a file not listed (yet) is an upload or this chat's own work. */
export function artifactCategory(
  entry: Pick<ArtifactEntry, "origin" | "category">
): ArtifactCategory {
  return entry.category ?? (entry.origin === "uploaded" ? "uploaded" : "created");
}

/** The file lives in the project library (a kept file keeps its chat group). */
export function isLibraryArtifact(entry: Pick<ArtifactEntry, "path">): boolean {
  return entry.path.startsWith("library/");
}

/** This chat's own files (everything but the shared project library). */
export function sessionArtifacts(artifacts: ReadonlyArray<ArtifactEntry>): ArtifactEntry[] {
  return artifacts.filter((entry) => artifactCategory(entry) !== "library");
}

/** Created + skill paths of this chat — the ones that light the unread dot. */
export function generatedArtifactPaths(artifacts: ReadonlyArray<ArtifactEntry>): string[] {
  return artifacts
    .filter((entry) => {
      const category = artifactCategory(entry);
      return category === "created" || category === "skills";
    })
    .map((entry) => entry.path);
}

/** Where the OS can open / reveal the file; null for refs the listing has not located. */
export function artifactDiskPath(
  entry: Pick<ArtifactEntry, "path" | "absolutePath">
): string | null {
  if (entry.absolutePath) return entry.absolutePath;
  return isAbsoluteLocalPath(entry.path) ? entry.path : null;
}

/** Session artifacts (`artifacts/…`, `skill_output/…`) can be promoted to the project library. */
export function canPromoteArtifact(
  entry: Pick<ArtifactEntry, "origin" | "path" | "category">
): boolean {
  const category = artifactCategory(entry);
  if (category !== "created" && category !== "skills") return false;
  return !isLibraryArtifact(entry) && isChatFileRef(entry.path);
}
