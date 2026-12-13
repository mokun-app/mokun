import fs from "node:fs";
import path from "node:path";

import { openHarnessOwnedDirSync } from "../tools/workspace-write/harness-fs.js";

const MAX_UPLOAD_FILENAME_BYTES = 240;
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/g;

/**
 * Preserve a user-facing upload name while removing path and filesystem hazards.
 * The returned value is always a single filename, never a path.
 */
export function safeUploadFilename(input: string, fallback = "upload"): string {
  const basename = path.posix.basename(input.normalize("NFC").replaceAll("\\", "/"));
  const cleaned = basename.replace(CONTROL_CHARACTERS, "_").trim();
  const candidate = cleaned && cleaned !== "." && cleaned !== ".." ? cleaned : fallback;
  const withoutLeadingSpecials = candidate.replace(/^[.-]+/, (prefix) => "_".repeat(prefix.length));
  return truncateFilename(withoutLeadingSpecials || "upload");
}

/**
 * Copy a file using its preferred name, adding a collision suffix without a
 * check-then-copy race. The destination is constrained to the supplied folder;
 * with `workspaceRoot` the folder is made without following a link planted
 * below that root (a cloned repo's `.mokun`).
 */
export function copyFileWithUniqueName(
  sourcePath: string,
  directory: string,
  preferredName: string,
  fallback = "upload",
  workspaceRoot?: string
): string {
  const resolvedDirectory = path.resolve(directory);
  if (workspaceRoot) {
    openHarnessOwnedDirSync(workspaceRoot, path.relative(workspaceRoot, resolvedDirectory));
  } else {
    fs.mkdirSync(resolvedDirectory, { recursive: true });
  }
  const filename = safeUploadFilename(preferredName, fallback);
  const parsed = path.posix.parse(filename);

  for (let counter = 1; ; counter += 1) {
    const candidateName = counter === 1 ? filename : collisionFilename(parsed, counter);
    const destination = path.resolve(resolvedDirectory, candidateName);
    if (path.dirname(destination) !== resolvedDirectory) {
      throw new Error("Upload filename escaped its destination directory");
    }
    try {
      fs.copyFileSync(sourcePath, destination, fs.constants.COPYFILE_EXCL);
      return destination;
    } catch (error) {
      if (!isAlreadyExistsError(error)) throw error;
    }
  }
}

function collisionFilename(parsed: path.ParsedPath, counter: number): string {
  const suffix = `-${counter}`;
  let stem = Array.from(parsed.name);
  while (
    stem.length > 0 &&
    Buffer.byteLength(`${stem.join("")}${suffix}${parsed.ext}`, "utf8") > MAX_UPLOAD_FILENAME_BYTES
  ) {
    stem = stem.slice(0, -1);
  }
  return `${stem.join("") || "upload"}${suffix}${parsed.ext}`;
}

function truncateFilename(filename: string): string {
  if (Buffer.byteLength(filename, "utf8") <= MAX_UPLOAD_FILENAME_BYTES) return filename;
  const parsed = path.posix.parse(filename);
  let stem = Array.from(parsed.name);
  while (
    stem.length > 0 &&
    Buffer.byteLength(`${stem.join("")}${parsed.ext}`, "utf8") > MAX_UPLOAD_FILENAME_BYTES
  ) {
    stem = stem.slice(0, -1);
  }
  const truncated = `${stem.join("")}${parsed.ext}`;
  if (Buffer.byteLength(truncated, "utf8") <= MAX_UPLOAD_FILENAME_BYTES) return truncated;
  let result = truncated;
  while (result && Buffer.byteLength(result, "utf8") > MAX_UPLOAD_FILENAME_BYTES) {
    result = Array.from(result).slice(0, -1).join("");
  }
  return result || "upload";
}

function isAlreadyExistsError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "EEXIST"
  );
}
