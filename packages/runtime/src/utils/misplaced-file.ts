/**
 * An empty file where a directory belongs. A Windows sandbox session marks a
 * missing path it has to deny with one, unless the path was named as a
 * directory; from then on nothing can be created below it.
 */

import { lstatSync, unlinkSync } from "node:fs";

import { noteSuppressedError } from "./unknown-error.js";

/** Deletes each of `directories` that is an empty file, so its owner can create it. A file with content stays. */
export function clearEmptyFilesAt(directories: readonly string[]): void {
  for (const directory of directories) {
    try {
      const found = lstatSync(directory, { throwIfNoEntry: false });
      if (found?.isFile() && found.size === 0) unlinkSync(directory);
    } catch (error) {
      noteSuppressedError("misplaced-file.clear", error, "best-effort");
    }
  }
}
