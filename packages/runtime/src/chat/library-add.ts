import fs from "node:fs";
import path from "node:path";
import { isPathInsideOrSame } from "@mokun/core";

import { safeFolderName } from "../design/design-unit-copy.js";
import { assertRealContainment, libraryNameFor } from "./chat-files.js";
import { CHAT_LIBRARY_DIR, chatProjectLibraryRoot } from "../workspace/chat-session-layout.js";
import { writeUserAddedMarker } from "./library-origin.js";

/**
 * Most bytes one add copies, a file or a whole folder (the project documents'
 * attach limit).
 * @provenance cap
 */
export const MAX_LIBRARY_ADD_BYTES = 25 * 1024 * 1024;

/**
 * Most files one added folder carries (the listing's own cap).
 * @provenance cap
 */
const MAX_LIBRARY_ADD_FILES = 2_000;

export type LibraryAddResult =
  | {
      success: true;
      ref: string;
      absolutePath: string;
      name: string;
      /** A file source: the file's own ref inside the new entry (`library/<name>/<file>`). */
      fileRef?: string;
    }
  | { success: false; error: string };

interface Measured {
  bytes: number;
  files: number;
}

/** Files and bytes under `dir`, links not followed; stops early past either cap. */
function measure(dir: string, total: Measured = { bytes: 0, files: 0 }): Measured {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (total.bytes > MAX_LIBRARY_ADD_BYTES || total.files > MAX_LIBRARY_ADD_FILES) break;
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) measure(abs, total);
    else if (entry.isFile()) {
      total.files += 1;
      total.bytes += fs.statSync(abs).size;
    }
  }
  return total;
}

/**
 * Copy a file or folder the user chose into the project's library as a new
 * entry (`library/<name>/…`, the unit rules of Keep: one top-level folder per
 * entry, `-N` on a taken name) and mark it as the user's own. The source is
 * only read. Symbolic links inside a folder are left out, so the copy holds
 * only what the chosen folder itself contains.
 */
export function addFileToProjectLibrary(input: {
  projectRoot: string;
  sourcePath: string;
  filename?: string;
  now?: Date;
  /** The user put it there (the default): the entry says so. An agent registering a file leaves no such claim. */
  userAdded?: boolean;
  /** The source may sit in the project itself (a file a chat made); a picked file may not. */
  fromProject?: boolean;
  /** Called with the absolute path of the file the add is about to create (a file source), before any byte lands. */
  beforeCreate?: (fileAbs: string) => void;
}): LibraryAddResult {
  const projectRoot = path.resolve(input.projectRoot);
  let source: string;
  let stat: fs.Stats;
  try {
    source = fs.realpathSync(input.sourcePath);
    stat = fs.statSync(source);
  } catch {
    return { success: false, error: "file not found" };
  }
  if (!stat.isFile() && !stat.isDirectory())
    return { success: false, error: "not a file or folder" };
  if (input.fromProject !== true && isPathInsideOrSame(fs.realpathSync(projectRoot), source)) {
    return { success: false, error: "that path is inside the project itself" };
  }
  const measured = stat.isDirectory() ? measure(source) : { bytes: stat.size, files: 1 };
  if (measured.bytes > MAX_LIBRARY_ADD_BYTES) return { success: false, error: "file too large" };
  if (measured.files > MAX_LIBRARY_ADD_FILES) return { success: false, error: "too many files" };

  const libraryRoot = chatProjectLibraryRoot(projectRoot);
  fs.mkdirSync(libraryRoot, { recursive: true });
  assertRealContainment(projectRoot, libraryRoot);
  const fileName = safeFolderName(
    path.basename(input.filename?.trim() || input.sourcePath),
    "file"
  );
  const wanted = stat.isDirectory() ? fileName : safeFolderName(path.parse(fileName).name, "file");
  const { name } = libraryNameFor(libraryRoot, wanted, () => false);
  const entryDir = path.join(libraryRoot, name);
  const staging = `${entryDir}.add-${process.pid}-${Date.now()}`;
  if (!stat.isDirectory()) input.beforeCreate?.(path.join(entryDir, fileName));
  try {
    if (stat.isDirectory()) {
      fs.cpSync(source, staging, {
        recursive: true,
        filter: (from) => !fs.lstatSync(from).isSymbolicLink()
      });
    } else {
      fs.mkdirSync(staging, { recursive: true });
      fs.copyFileSync(source, path.join(staging, fileName));
    }
    if (input.userAdded !== false) writeUserAddedMarker(staging, input.now);
    fs.renameSync(staging, entryDir);
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
  }
  const ref = `${CHAT_LIBRARY_DIR}/${name}`;
  return {
    success: true,
    ref,
    absolutePath: entryDir,
    name,
    ...(stat.isFile() ? { fileRef: `${ref}/${fileName}` } : {})
  };
}
