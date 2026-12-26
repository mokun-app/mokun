/**
 * `read_skill_file` with `to`: copy a skill-package file (or folder) into the
 * chat byte for byte. A template example is often hundreds of kilobytes and a
 * logo or font is binary — neither fits through a text read followed by a
 * create, and the copy needs no model tokens at all.
 *
 * The destination obeys the same rules as a move: the shared write-target
 * resolver, the sandbox, the chat deliverable scope (`artifacts/`), and a
 * checkpoint before each file it replaces.
 */

import { createHash } from "node:crypto";
import { copyFileSync, lstatSync, mkdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import {
  shouldRedirectChatDeliverablePath,
  suggestChatArtifactPath
} from "../../../workspace/chat-deliverable-path-policy.js";
import type { ChatDeliverableScope } from "../../../workspace/chat-session-layout.js";
import { resolveRealPathInsideSkill } from "../../../skills/skill-package-links.js";
import { normalizeSkillRelativePath } from "../../../skills/skill-path-resolve.js";
import { type SkillPathLookup } from "../../../utils/skill-grant-roots.js";
import { planFolderCopy, skillFolderFiles } from "../../../skills/skill-folder-copy-plan.js";
import { skillPathFailureMessage } from "../../../skills/skill-path-suggest.js";
import { isStarterSource, noteStarterCopy } from "../../../design/design-starter-copy-check.js";
import { noteSuppressedError, unknownErrorMessage } from "../../../utils/unknown-error.js";
import { CheckpointRefusedError } from "./tool-write-context.js";
import {
  canonicalizeFsPath,
  relativeInside,
  type CanonicalPath
} from "../../../utils/path-identity.js";
import { consentBearingTarget } from "../../../agent/policy/path-boundary-consent.js";
import { projectControlEntry } from "../../../agent/policy/path-boundary-roots.js";
import { validateWriteTarget } from "../../../workspace/guards.js";
import {
  resolveValidatedWriteTarget,
  writeTargetRoots,
  type WriteTargetContext
} from "../../artifact/write-target.js";
import {
  checkpointSubjectPath,
  displayGrantedPath,
  type WorkspaceGrant
} from "../../sandbox-roots.js";

export interface SkillFileCopyContext {
  workspaceRoot: string;
  grants: readonly WorkspaceGrant[];
  deliverableScope: ChatDeliverableScope | null;
  /** The active skill owns its deliverable (same flag the write tools read). */
  skillOwnsOutput?: boolean;
  /** Checkpoint hook of the write plane (throws `CheckpointRefusedError`). */
  beforeWrite(physicalPath: string): void;
}

/**
 * The first existing component between the containing root and `abs` (the
 * file itself included) that is a symbolic link. The sandbox checks where a
 * path resolves; a copy must also not write through a link a package or an
 * earlier run left inside `artifacts/`. The containing root is found by
 * canonical identity (case-folded per volume, `/var` and `/private/var` the
 * same object); a path no root contains is refused, never waved through.
 */
function symlinkOnPath(roots: readonly CanonicalPath[], abs: string): string | null {
  const target = path.resolve(abs);
  const prefixes: string[] = [];
  for (let cursor = path.dirname(target); ; cursor = path.dirname(cursor)) {
    prefixes.push(cursor);
    if (path.dirname(cursor) === cursor) break;
  }
  const base = prefixes.find((prefix) => {
    const identity = canonicalizeFsPath(prefix);
    return roots.some((root) => relativeInside(root, identity) === "");
  });
  if (base === undefined) throw new Error(`${abs} is outside every folder a copy may write to.`);
  let current = base;
  for (const segment of path.relative(base, target).split(path.sep)) {
    current = path.join(current, segment);
    try {
      if (lstatSync(current).isSymbolicLink()) return current;
    } catch (error) {
      noteSuppressedError("skill-file-copy-handler.symlinkOnPath", error, "probe");
      // Nothing exists from here on, so nothing below can be a link.
      return null;
    }
  }
  return null;
}

function isDirectory(abs: string): boolean {
  try {
    return statSync(abs).isDirectory();
  } catch (error) {
    noteSuppressedError("skill-file-copy-handler.stat", error, "probe");
    return false;
  }
}

/** Digest of the source bytes of a single-file copy: lets later checks tell an untouched copy from an edited one. */
function singleFileDigest(pairs: readonly CopyPair[]): { sha256?: string } {
  const only = pairs.length === 1 ? pairs[0] : undefined;
  return only ? { sha256: createHash("sha256").update(readFileSync(only.from)).digest("hex") } : {};
}

function failure(error: string): string {
  return JSON.stringify({ success: false, error });
}

interface CopyPair {
  from: string;
  to: string;
}

/** The folder copy as absolute source/target pairs: sources resolved inside the package. */
function folderPairs(
  skill: SkillPathLookup,
  rel: string,
  destAbs: string,
  destIsFolder: boolean
): CopyPair[] {
  const files = skillFolderFiles(skill.sourceDir, rel).map((file) => file.slice(rel.length + 1));
  return planFolderCopy(files, rel, destAbs, destIsFolder).map((pair) => ({
    from: resolveRealPathInsideSkill(skill.sourceDir, `${rel}/${pair.from}`),
    to: pair.to
  }));
}

/** The first destination a copy may not write, as the call's failure answer; null when all are fine. */
function destinationRefusal(
  pairs: readonly CopyPair[],
  ctx: SkillFileCopyContext,
  target: WriteTargetContext
): string | null {
  const writeRoots = writeTargetRoots(target);
  const roots = [ctx.workspaceRoot, ...writeRoots].map((root) => canonicalizeFsPath(root));
  for (const pair of pairs) {
    validateWriteTarget(ctx.workspaceRoot, pair.to, writeRoots);
    // The policy plane judged `to` only; a folder copy places siblings too.
    const control =
      consentBearingTarget(pair.to, ctx.workspaceRoot) ?? projectControlEntry(pair.to);
    if (control) {
      return failure(
        `A skill copy never writes ${control} (a consent-bearing project file). Copy to a folder that holds only the template's own files.`
      );
    }
    const link = symlinkOnPath(roots, pair.to);
    if (link) {
      return failure(
        `${displayGrantedPath(link, target)} is a symbolic link — a copy never writes through one. Choose another destination.`
      );
    }
  }
  return null;
}

export function copySkillPackagePath(
  skill: SkillPathLookup,
  relativePath: string,
  to: string,
  ctx: SkillFileCopyContext
): string {
  try {
    const rel = normalizeSkillRelativePath(relativePath);
    let sourceAbs: string;
    try {
      sourceAbs = resolveRealPathInsideSkill(skill.sourceDir, rel);
    } catch (error) {
      return failure(skillPathFailureMessage(error, rel, [skill]));
    }
    const isFolder = statSync(sourceAbs).isDirectory();
    const offScope = shouldRedirectChatDeliverablePath(to, {
      deliverableScope: ctx.deliverableScope,
      skillOwnsOutput: ctx.skillOwnsOutput === true,
      workspaceRoot: ctx.workspaceRoot
    });
    if (offScope) {
      return failure(
        `${to} is outside artifacts/ — chat files stay under artifacts/. Copy to ${suggestChatArtifactPath(to, ctx.workspaceRoot)} instead.`
      );
    }
    const target: WriteTargetContext = {
      workspaceRoot: ctx.workspaceRoot,
      grants: ctx.grants,
      deliverableScope: ctx.deliverableScope,
      skillOwnsOutput: ctx.skillOwnsOutput === true
    };
    const dest = resolveValidatedWriteTarget(to, target, "entry");
    const pairs = isFolder
      ? folderPairs(skill, rel, dest.absPath, isDirectory(dest.absPath))
      : [{ from: sourceAbs, to: dest.absPath }];
    if (pairs.length === 0) return failure(`${rel} holds no files to copy`);
    const refusal = destinationRefusal(pairs, ctx, target);
    if (refusal) return refusal;
    const written: string[] = [];
    let bytes = 0;
    for (const pair of pairs) {
      ctx.beforeWrite(checkpointSubjectPath(pair.to, ctx.workspaceRoot));
      mkdirSync(path.dirname(pair.to), { recursive: true });
      copyFileSync(pair.from, pair.to);
      bytes += statSync(pair.to).size;
      written.push(displayGrantedPath(pair.to, target));
    }
    const digest = singleFileDigest(pairs);
    if (digest.sha256 && pairs[0] && isStarterSource(rel))
      noteStarterCopy(pairs[0].to, digest.sha256);
    return JSON.stringify({
      success: true,
      copied: isFolder ? `${rel}/ (${written.length} files)` : rel,
      to: written.length === 1 ? written[0] : displayGrantedPath(dest.absPath, target),
      bytes,
      ...digest,
      writtenPaths: written,
      note: "Copied byte for byte; the content did not pass through the conversation. Edit the copy with workspace_replace."
    });
  } catch (error) {
    if (error instanceof CheckpointRefusedError) return failure(error.message);
    return failure(unknownErrorMessage(error));
  }
}
