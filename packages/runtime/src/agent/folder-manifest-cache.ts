/**
 * Working-folder manifest cache for the `mokun/folder` history source: one
 * bounded disk walk per settled change burst (keyed on the shared change
 * feed's revision), not one per submit.
 */

import { buildFolderManifest, type FolderManifest } from "./folder-manifest.js";
import { workspaceChangeFeed } from "../tools/workspace/workspace-change-feed.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

export class FolderManifestCache {
  private entry: { folder: string; revision: number; manifest: Promise<FolderManifest> } | null =
    null;

  get(folder: string): Promise<FolderManifest> {
    const revision = workspaceChangeFeed(folder).revision;
    if (this.entry && this.entry.folder === folder && this.entry.revision === revision) {
      return this.entry.manifest;
    }
    const manifest = buildFolderManifest(folder);
    this.entry = { folder, revision, manifest };
    // A failed walk must not stick: the next submit retries.
    manifest.catch((error: unknown) => {
      noteSuppressedError("folder-manifest-cache.get", error, "probe");
      if (this.entry?.manifest === manifest) this.entry = null;
    });
    return manifest;
  }
}
