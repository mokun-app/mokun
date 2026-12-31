/**
 * `fileChangePreview`: what the agent changed in a file in this conversation —
 * a unified diff between the state before the newest checkpoint run that
 * touched it (`CheckpointManager.previousVersion`, read only) and the file
 * now. Text files compare as they are; Word / PowerPoint / Excel / PDF compare
 * as the document plane's text (`extractDocumentArtifact`), the same text the
 * model reads. The Canvas renders the diff; no client diffs files.
 */

import { createRequire } from "node:module";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";

import type * as Diff from "diff";

import { isStructuredDocumentPath } from "../tools/definitions/handlers/workspace-document-read.js";
import { extractDocumentArtifact } from "../tools/document/extract-artifact.js";
import { unknownErrorMessage } from "../utils/unknown-error.js";
import { resolvePreviewTarget } from "./document-preview.js";
import { loadOnce } from "../utils/load-once.js";

const requireOwn = createRequire(import.meta.url);
const diffLibrary = loadOnce(() => requireOwn("diff") as typeof Diff);

/** Files above this compare only through the document plane (or not at all). */
const MAX_TEXT_BYTES = 2 * 1024 * 1024; // @provenance cap
/** The diff a client receives; longer diffs are cut and flagged. */
export const MAX_DIFF_CHARS = 400_000; // @provenance cap

interface EarlierVersion {
  runId: string;
  label: string;
  startedAt: number;
  existed: boolean;
  snapshotPath?: string;
}

/** The file before a run, and the copy of what the run left once a later one changed it. */
export interface RunFileSides {
  before: EarlierVersion;
  afterPath?: string;
}

export interface PreviousVersionSource {
  previousVersion?(filePath: string): EarlierVersion | null;
  runFileChange?(runId: string, filePath: string): RunFileSides | null;
}

export interface FileChangePreviewResult {
  success: boolean;
  /** Label and start of the run that made the change. */
  label?: string;
  changedAt?: number;
  /** The run created the file — there is no earlier version to compare. */
  created?: boolean;
  /** How both sides were read: as text, or as the document plane's text. */
  compared?: "text" | "document";
  diff?: string;
  additions?: number;
  deletions?: number;
  truncated?: boolean;
  error?: string;
}

/** UTF-8 text without NULs in its head — anything else is not compared as text. */
function asText(bytes: Buffer): string | null {
  if (bytes.length > MAX_TEXT_BYTES || bytes.subarray(0, 8192).includes(0)) return null;
  return bytes.toString("utf8");
}

async function documentText(filePath: string): Promise<string | null> {
  try {
    const artifact = await extractDocumentArtifact(filePath);
    return artifact.text.trim() ? artifact.text : null;
  } catch (error) {
    console.warn(`[file-change-preview] ${path.basename(filePath)}: ${unknownErrorMessage(error)}`);
    return null;
  }
}

function countChanges(patch: string): { additions: number; deletions: number } {
  let additions = 0;
  let deletions = 0;
  for (const line of patch.split("\n")) {
    if (line.startsWith("+") && !line.startsWith("+++")) additions += 1;
    else if (line.startsWith("-") && !line.startsWith("---")) deletions += 1;
  }
  return { additions, deletions };
}

const NOT_KEPT = { success: false, error: "The earlier version was not kept." };

/** What the newest run that touched the file changed in it. */
export async function fileChangePreview(
  workspaceRoot: string,
  requested: string,
  roots: readonly string[],
  checkpoints: PreviousVersionSource | undefined
): Promise<FileChangePreviewResult> {
  const resolved = resolvePreviewTarget(workspaceRoot, requested, roots);
  if (!resolved.ok) return { success: false, error: resolved.error };
  const previous = checkpoints?.previousVersion?.(resolved.target) ?? null;
  if (!previous) {
    return {
      success: false,
      error: "No earlier version — the agent has not changed this file in this chat."
    };
  }
  const run = { label: previous.label, changedAt: previous.startedAt };
  if (!previous.existed) return { success: true, ...run, created: true };
  if (!previous.snapshotPath) return NOT_KEPT;
  return { ...run, ...(await compareFiles(previous.snapshotPath, resolved.target, requested)) };
}

/**
 * What the run `runId` changed in the file, whatever later runs did to it: a file it created or
 * deleted is compared with nothing.
 */
export async function runFileChangePreview(
  workspaceRoot: string,
  requested: string,
  roots: readonly string[],
  checkpoints: PreviousVersionSource | undefined,
  runId: string
): Promise<FileChangePreviewResult> {
  const candidate = path.resolve(workspaceRoot, requested);
  const present = existsSync(candidate);
  const resolved = present ? resolvePreviewTarget(workspaceRoot, requested, roots) : null;
  if (resolved && !resolved.ok) return { success: false, error: resolved.error };
  const target = resolved?.ok ? resolved.target : candidate;
  const change = checkpoints?.runFileChange?.(runId, target);
  if (!change) return NOT_KEPT;
  const { before, afterPath } = change;
  const compared = await compareFiles(
    before.snapshotPath ?? null,
    afterPath ?? (present ? target : null),
    requested
  );
  return { label: before.label, changedAt: before.startedAt, ...compared };
}

/** Both sides as text, or as the document plane's text; null is a side with no file. */
async function bothSides(
  beforePath: string | null,
  afterPath: string | null,
  name: string
): Promise<{ compared: "text" | "document"; before: string | null; after: string | null }> {
  // A PDF or Office file can pass the NUL probe, so its format decides first.
  if (!isStructuredDocumentPath(name)) {
    const [before, after] = await Promise.all(
      [beforePath, afterPath].map(async (side) => (side ? asText(await readFile(side)) : ""))
    );
    if (before != null && after != null) return { compared: "text", before, after };
  }
  const [before = null, after = null] = await Promise.all(
    [beforePath, afterPath].map(async (side) => (side ? documentText(side) : ""))
  );
  return { compared: "document", before, after };
}

async function compareFiles(
  beforePath: string | null,
  afterPath: string | null,
  requested: string
): Promise<FileChangePreviewResult> {
  const name = path.basename(requested);
  const { compared, before, after } = await bothSides(beforePath, afterPath, name);
  if (before === null || after === null) {
    return { success: false, error: "This file has no text to compare." };
  }
  const patch = diffLibrary().createTwoFilesPatch(name, name, before, after, "before", "now", {
    context: 3
  });
  const truncated = patch.length > MAX_DIFF_CHARS;
  return {
    success: true,
    compared,
    diff: truncated ? patch.slice(0, MAX_DIFF_CHARS) : patch,
    ...countChanges(patch),
    ...(truncated ? { truncated: true } : {})
  };
}
