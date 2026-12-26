/**
 * The write plane's subjects and what follows a tool's write: the result's own
 * verdict, deliverable notes, artifact versions, design-page assets and revert
 * fingerprints.
 */

import path from "node:path";
import { isToolResultFailure } from "../../tool-result/tool-result-outcome.js";
import { versionArtifactPreImage } from "../../artifact/artifact-manifest.js";
import { prepareDesignPageAssets } from "../../../design/design-system-page-assets.js";
import { noteSuppressedError } from "../../../utils/unknown-error.js";
import { resolveWorkspaceToolAbsPath } from "../../../workspace/workspace-path-resolve.js";
import { extractWrittenPathsFromResult } from "../../write-result-contract.js";
import { notifyWorkspaceAgentEdit } from "../../workspace/workspace-tools.js";
import { isRegularFile, readTextOrNull } from "../../workspace-write/tool-write-evaluation.js";
import type { WritePlaneDeps } from "./tool-write-context.js";

export interface WriteSubject {
  logical: string;
  physicalRel: string;
  abs: string;
}

export function writeSubject(
  workspaceRoot: string,
  physical: string,
  logical: string
): WriteSubject {
  const abs = path.resolve(workspaceRoot, physical);
  const rel = path.relative(workspaceRoot, abs);
  const physicalRel = rel.startsWith("..") || path.isAbsolute(rel) ? abs : rel;
  return { logical, physicalRel, abs };
}

function parseResult(result: string): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(result) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch (error) {
    noteSuppressedError("tool-write-aftermath.parseResult", error, "probe");
    return null;
  }
}

/** Whether a write-tool result reports success (JSON-aware, not substring matching). */
export function writeSucceeded(result: string): boolean {
  const parsed = parseResult(result);
  if (parsed) return parsed.success !== false;
  return !isToolResultFailure(result);
}

/** A failed result that still changed something (e.g. 2 of 3 deletes landed). */
export function writePartiallySucceeded(result: string): boolean {
  return parseResult(result)?.partial === true;
}

export function noteDeliverableWrites(
  workspaceRoot: string,
  subjects: ReadonlyMap<string, WriteSubject>,
  result: string,
  note: WritePlaneDeps["noteDeliverableWrite"]
): void {
  if (!note) return;
  const written = new Set([...subjects.values()].map((subject) => subject.physicalRel));
  for (const path of extractWrittenPathsFromResult(result)) {
    written.add(
      writeSubject(workspaceRoot, resolveWorkspaceToolAbsPath(path, workspaceRoot), path)
        .physicalRel
    );
  }
  for (const path of written) note(path.replace(/\\/g, "/"));
}

/**
 * Executor-owned writes are the tools outside the artifact family (the
 * artifact tools write through their handler and version themselves): an
 * artifact they changed keeps its replaced content as a version too.
 */
export async function versionEditedArtifacts(
  workspaceRoot: string,
  executorSubjects: readonly WriteSubject[],
  preWriteContents: ReadonlyMap<string, string | null>,
  toolName: string
): Promise<void> {
  for (const subject of executorSubjects) {
    const before = preWriteContents.get(subject.physicalRel);
    if (before == null || !isRegularFile(subject.abs)) continue;
    if (readTextOrNull(subject.abs) === before) continue;
    try {
      await versionArtifactPreImage(workspaceRoot, subject.abs, before, toolName);
    } catch (error) {
      noteSuppressedError("tool-write-aftermath.version-artifact", error, "best-effort");
    }
  }
}

/** Copies are checkpointed like any write (rewind removes them); a refused one is skipped. */
export async function prepareWrittenPageAssets(
  workspaceRoot: string,
  subjects: ReadonlyMap<string, WriteSubject>,
  result: string,
  beforeCopy: (targetAbs: string) => void
): Promise<void> {
  const written = [
    ...[...subjects.values()].map((subject) => subject.abs),
    ...extractWrittenPathsFromResult(result).map((written) =>
      resolveWorkspaceToolAbsPath(written, workspaceRoot)
    )
  ];
  try {
    await prepareDesignPageAssets({ workspaceRoot, written, beforeCopy });
  } catch (error) {
    noteSuppressedError("tool-write-aftermath.design-page-assets", error, "best-effort");
  }
}

export function recordPostWriteFingerprints(
  deps: WritePlaneDeps,
  subjects: ReadonlyMap<string, WriteSubject>,
  result: string
): void {
  const physical = new Set(subjects.keys());
  for (const written of extractWrittenPathsFromResult(result)) {
    const abs = resolveWorkspaceToolAbsPath(written, deps.workspaceRoot);
    const subject = writeSubject(deps.workspaceRoot, abs, written);
    physical.add(subject.physicalRel);
    // A handler-owned write is this session's own edit too: without the note the
    // file watcher calls it external and the next text edit is refused until a re-read.
    notifyWorkspaceAgentEdit(deps.workspaceRoot, subject.physicalRel, deps.sessionId ?? "");
  }
  const sink = deps.checkpointManager;
  if (!sink) return;
  const paths = [...physical];
  if (paths.length === 0) return;
  if (sink.recordAfterWriteBatch) sink.recordAfterWriteBatch(paths);
  else for (const p of paths) sink.recordAfterWrite?.(p);
}
