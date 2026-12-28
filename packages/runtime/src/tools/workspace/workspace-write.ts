import { appendFile as appendFileAsync, mkdir, readFile } from "node:fs/promises";
import * as path from "node:path";
import { applyWorkspacePatch, type AppliedWorkspacePatch } from "../workspace-write/patch.js";
import { ReadStateTracker, FileLock, validateSandbox } from "../../workspace/guards.js";
import { recordWritten } from "../workspace-write/edit-preflight.js";
import type { OfferedTools } from "../tool-result/tool-diagnostic-envelope.js";
import {
  replaceManyAcrossFiles,
  type FileEdit,
  type FileEditBatch,
  type ReplaceAcrossFilesResult
} from "../workspace-write/replace-across-files.js";
import {
  assertJsonAppendAllowed,
  assessWriteStructure
} from "../workspace-write/structural-validation.js";
import {
  assertTargetIsWritableFile,
  storedDiffersField,
  normalizeForDuplicateDetection,
  prepareWriteContent
} from "../workspace-write/write-content.js";
import { type EditFileResult, type WriteFileResult } from "../workspace-write/write-results.js";
import {
  replaceInFile,
  replaceManyInFile,
  type ReplaceContext
} from "../workspace-write/replace-in-file.js";
import { writeFileAtomicAsync } from "../../utils/atomic-write.js";
import {
  decodedText,
  encodeAppendTail,
  encodeOverwrite,
  readAppendTarget
} from "../../utils/text-file-codec.js";

export { ReadStateTracker, validateSandbox };
export {
  isPartialReplaceCommit,
  type AppendFileResult,
  type CreateFileResult,
  type EditFileResult,
  type EditFileSuccess,
  type WriteFileResult
} from "../workspace-write/write-results.js";

/** An append as stored: a newline is put between a file that lacks one and the new text. */
export function appendedText(existing: string, content: string) {
  const needsBoundaryNewline =
    existing.length > 0 && !existing.endsWith("\n") && !content.startsWith("\n");
  const tail = needsBoundaryNewline ? `\n${content}` : content;
  return { tail, combined: `${existing}${tail}`, needsBoundaryNewline };
}

export interface WorkspaceWriteOptions {
  tracker?: ReadStateTracker;
  extraRoots?: string[];
}

export class WorkspaceWriteTools {
  /** The read record this instance guards writes with (identity is compared by its owner). */
  readonly tracker: ReadStateTracker | undefined;
  private readonly extraRoots: string[];

  constructor(
    private readonly workspaceRoot: string,
    options?: WorkspaceWriteOptions
  ) {
    this.tracker = options?.tracker;
    this.extraRoots = options?.extraRoots ?? [];
  }

  private resolvePath(relativePath: string): string {
    // Every WriteTools path is a mutation target: protected targets refused under any spelling.
    return validateSandbox(this.workspaceRoot, relativePath, this.extraRoots, { access: "write" });
  }

  /** Optional capable-model patch syntax; old_string/new_string remains the default path. */
  async applyPatch(
    patch: string,
    mapPath?: (patchPath: string) => string,
    offered?: OfferedTools
  ): Promise<AppliedWorkspacePatch> {
    return applyWorkspacePatch(patch, {
      workspaceRoot: this.workspaceRoot,
      extraRoots: this.extraRoots,
      ...(this.tracker ? { tracker: this.tracker } : {}),
      ...(mapPath ? { mapPath } : {}),
      ...(offered ? { offered } : {})
    });
  }

  /**
   * Under the file lock: an external edit, or a change since the model last read
   * the file, stops the overwrite. A file the tracker never saw is overwritten —
   * its state is empty after a restart, resume or compaction, and the checkpoint
   * keeps the old bytes.
   */
  private async assertWriteAllowed(absPath: string, relativePath: string): Promise<void> {
    if (this.tracker?.isExternallyModified(absPath)) {
      throw new Error(
        `Safety Guard: File "${relativePath}" was modified outside the agent. Call workspace_read before editing.`
      );
    }
    if (this.tracker?.hasRecord(absPath) && (await this.tracker.isStale(absPath))) {
      throw new Error(
        `Safety Guard: File "${relativePath}" changed since you last read it. Call workspace_read before overwriting.`
      );
    }
  }

  /**
   * Atomic write. An existing file the model read and that has since changed is
   * refused; creating a missing or never-read path needs no prior read.
   */
  async write(
    relativePath: string,
    content: string,
    offered?: OfferedTools
  ): Promise<WriteFileResult> {
    assertJsonAppendAllowed(relativePath, "", offered);
    const absPath = this.resolvePath(relativePath);

    await FileLock.acquire(absPath);
    try {
      await this.assertWriteAllowed(absPath, relativePath);
      await assertTargetIsWritableFile(absPath, relativePath);
      const prepared = prepareWriteContent(relativePath, content);
      content = prepared.content;
      const structure = await assessWriteStructure(relativePath, undefined, content, "write");
      await writeFileAtomicAsync(absPath, content, { followSymlinks: true });

      // Record the new mtime so subsequent replace/edit calls don't require
      // an extra read — the model already knows the content it just wrote.
      await recordWritten(this.tracker, absPath);

      const bytes = Buffer.byteLength(content, "utf8");
      return {
        success: true,
        path: path.relative(this.workspaceRoot, absPath),
        bytes,
        ...storedDiffersField(prepared.storedDiffers),
        ...(structure.warning ? { warning: structure.warning } : {}),
        ...(structure.issues.length > 0 ? { structure_issues: structure.issues } : {})
      };
    } finally {
      FileLock.release(absPath);
    }
  }

  /**
   * Create or overwrite a file. Overwrites existing files (O_TRUNC semantics)
   * and keeps their encoding when the content changes; a new file is UTF-8.
   * Does NOT require a prior read — this is intentional for full-file rewrites.
   */
  async create(
    relativePath: string,
    content: string,
    offered?: OfferedTools
  ): Promise<WriteFileResult> {
    assertJsonAppendAllowed(relativePath, "", offered);
    const absPath = this.resolvePath(relativePath);

    await FileLock.acquire(absPath);
    try {
      await assertTargetIsWritableFile(absPath, relativePath);
      let previous: Buffer | undefined;
      try {
        previous = await readFile(absPath);
      } catch {
        previous = undefined;
      }
      const existing = previous ? decodedText(previous) : undefined;
      const prepared = prepareWriteContent(relativePath, content);
      content = prepared.content;
      const structure = await assessWriteStructure(relativePath, existing, content, "create");
      const stored = encodeOverwrite(content, previous);
      await writeFileAtomicAsync(absPath, stored.bytes, { followSymlinks: true });
      // Record as read so workspace_replace/edit can follow without a manual read.
      await recordWritten(this.tracker, absPath);
      return {
        success: true,
        path: path.relative(this.workspaceRoot, absPath),
        bytes: stored.bytes.length,
        ...(existing !== undefined ? { host_upgrade: "create_overwrite" as const } : {}),
        ...storedDiffersField([...prepared.storedDiffers, ...stored.storedDiffers]),
        ...(structure.warning ? { warning: structure.warning } : {}),
        ...(structure.issues.length > 0 ? { structure_issues: structure.issues } : {})
      };
    } finally {
      FileLock.release(absPath);
    }
  }

  /** {@link replaceInFile} on a path this instance resolves for writing. */
  async replace(
    relativePath: string,
    oldText: string,
    newText: string,
    options?: { replaceAll?: boolean; offered?: OfferedTools }
  ): Promise<EditFileResult> {
    return replaceInFile(this.replaceContext(), relativePath, oldText, newText, options);
  }

  /** {@link replaceManyInFile} on a path this instance resolves for writing. */
  async replaceMany(
    relativePath: string,
    edits: FileEdit[],
    options?: { offered?: OfferedTools }
  ): Promise<EditFileResult> {
    return replaceManyInFile(this.replaceContext(), relativePath, edits, options);
  }

  private replaceContext(): ReplaceContext {
    return {
      resolvePath: (relativePath) => this.resolvePath(relativePath),
      tracker: this.tracker
    };
  }

  /** Batched search/replace across files — all files validated in memory, then one transaction. */
  async replaceManyAcrossFiles(
    batches: FileEditBatch[],
    offered?: OfferedTools
  ): Promise<ReplaceAcrossFilesResult> {
    return replaceManyAcrossFiles(
      {
        resolvePath: (relativePath) => this.resolvePath(relativePath),
        tracker: this.tracker,
        ...(offered ? { offered } : {})
      },
      batches
    );
  }

  /**
   * Append content to the end of a file.
   */
  async append(
    relativePath: string,
    content: string,
    offered?: OfferedTools
  ): Promise<WriteFileResult> {
    if (content.trim().length === 0) {
      throw new Error(`Safety Guard: Refusing to append empty content to "${relativePath}".`);
    }
    assertJsonAppendAllowed(relativePath, "", offered);
    const absPath = this.resolvePath(relativePath);

    await FileLock.acquire(absPath);
    try {
      await assertTargetIsWritableFile(absPath, relativePath);

      // appendFile creates the file if absent.
      const current = await readAppendTarget(absPath);
      const existing = current?.text ?? "";

      const normalizedExisting = normalizeForDuplicateDetection(existing);
      const normalizedAppend = normalizeForDuplicateDetection(content);
      if (
        normalizedAppend.length >= 80 &&
        normalizedExisting.length > 0 &&
        normalizedExisting.includes(normalizedAppend)
      ) {
        throw new Error(
          `Safety Guard: workspace_append refused duplicate content for "${relativePath}". ` +
            "This exact block is already present in the file. Do not append it again; " +
            "use workspace_read to inspect the current file, then workspace_replace " +
            "for a targeted fix or workspace_create for an intentional clean full-file repair."
        );
      }

      assertJsonAppendAllowed(relativePath, existing, offered);

      const {
        tail: contentToAppend,
        combined,
        needsBoundaryNewline
      } = appendedText(existing, content);
      const structure = await assessWriteStructure(relativePath, existing, combined, "append", {
        rawAppend: content
      });

      const tail = encodeAppendTail(contentToAppend, current?.codec);
      const parent = path.dirname(absPath);
      await mkdir(parent, { recursive: true });
      await appendFileAsync(absPath, tail);
      await recordWritten(this.tracker, absPath);

      return {
        success: true,
        path: path.relative(this.workspaceRoot, absPath),
        bytes: tail.length,
        ...(needsBoundaryNewline ? { boundary_newline_inserted: true } : {}),
        ...(structure.warning ? { warning: structure.warning } : {}),
        ...(structure.issues.length > 0 ? { structure_issues: structure.issues } : {})
      };
    } finally {
      FileLock.release(absPath);
    }
  }
}
