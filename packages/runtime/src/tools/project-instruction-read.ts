/** Bounded, boundary-checked reading of one instruction file. */

import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import { neutralizeControlMarkers } from "../utils/control-marker-neutralizer.js";
import { readPlainWorkspaceFile } from "../utils/harness-fs.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { boundInstructionBody } from "./instruction-section-index.js";

/** Codex-shaped bound (32 KiB) — still truncated, never unbounded. */
export const MAX_PROJECT_CHARS = 32_768; // @provenance external

/** Bytes of one workspace instruction file read before it is cut to its character budget. @provenance cap */
const MAX_INSTRUCTION_FILE_BYTES = 2 * 1024 * 1024;

export function safeMtime(filePath: string): number {
  try {
    return statSync(filePath).mtimeMs;
  } catch (error) {
    noteSuppressedError("project-instruction-read.safeMtime", error, "probe");
    return 0;
  }
}

const warnedRefusals = new Set<string>();

/** One console line per refused file, so a link out of the workspace is not silent. */
function warnRefused(filePath: string): void {
  if (warnedRefusals.has(filePath)) return;
  warnedRefusals.add(filePath);
  console.warn(
    `[project-instructions] ${filePath} links outside this folder or is a credential file; not loaded`
  );
}

interface BoundedRead {
  text: string;
  /** The file exists but the workspace boundary refused it. */
  refused: boolean;
}

/** `root` set: a workspace file, read only while it stays inside that workspace (no link out, no credential). */
export function readBoundedDetailed(
  filePath: string,
  maxChars: number,
  root?: string
): BoundedRead {
  try {
    let text: string;
    if (root === undefined) {
      text = readFileSync(filePath, "utf8");
    } else {
      const read = readPlainWorkspaceFile(
        root,
        path.relative(root, filePath),
        MAX_INSTRUCTION_FILE_BYTES
      );
      if (!read.ok) {
        if (read.reason === "refused") warnRefused(filePath);
        return { text: "", refused: read.reason === "refused" };
      }
      text = read.text;
    }
    const trimmed = text.trim();
    const raw = neutralizeControlMarkers(trimmed);
    const leading = text.slice(0, text.length - text.trimStart().length);
    const lineOffset = leading.split("\n").length - 1;
    const readPath = root === undefined ? filePath : path.relative(root, filePath);
    return { text: boundInstructionBody(raw, maxChars, readPath, lineOffset), refused: false };
  } catch (error) {
    noteSuppressedError("project-instruction-read.readBounded", error, "probe");
    return { text: "", refused: false };
  }
}

export function readBounded(filePath: string, maxChars: number, root?: string): string {
  return readBoundedDetailed(filePath, maxChars, root).text;
}
