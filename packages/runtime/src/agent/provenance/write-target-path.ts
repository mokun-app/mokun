/**
 * Which file a written path names. A path is classified with `..` resolved and
 * the links of the workspace followed, never only as it was spelled.
 */

import path from "node:path";

import type { WriteSite } from "../../tools/workspace-write/write-site.js";
import { toWorkspaceRelativePath } from "../../workspace/workspace-path-resolve.js";
import { consentSpellings } from "../policy/path-boundary-consent.js";
import {
  autoRunKindOfPath,
  isStandingInstructionPath,
  type AutoRunKind
} from "./persistent-instruction-sinks.js";

export interface WriteTargetPath {
  /** The resolved path: relative to the workspace, absolute outside it. */
  path: string;
  /** Further names of the same file on disk. */
  aliases?: string[];
}

/** Undefined for a path that names nothing. */
export function resolveWriteTargetPath(raw: string, site?: WriteSite): WriteTargetPath | undefined {
  if (!raw.trim()) return undefined;
  if (!site) {
    return { path: path.posix.normalize(raw.replace(/\\/g, "/").trim()) };
  }
  const resolved = toWorkspaceRelativePath(raw, site.workspaceRoot);
  return { path: resolved, aliases: consentSpellings(raw, site.workspaceRoot).spellings };
}

export interface WriteTargetClass {
  /** Every name of the file lies under `artifacts/`: Mokun's own output. */
  artifact: boolean;
  standingInstruction: boolean;
  autoRun?: AutoRunKind;
}

/** A file counts as what any of its names says it is. */
export function classifyWriteTarget(target: {
  path: string;
  aliases?: string[];
}): WriteTargetClass {
  const names = [target.path, ...(target.aliases ?? [])];
  const autoRun = names.map(autoRunKindOfPath).find((kind) => kind !== undefined);
  return {
    artifact: names.every((name) => name.toLowerCase().startsWith("artifacts/")),
    standingInstruction: names.some(isStandingInstructionPath),
    ...(autoRun ? { autoRun } : {})
  };
}
