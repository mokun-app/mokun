/**
 * Executor write plane — the choke point every builtin write passes through
 * (main agent AND sub-agents), driven by the `TOOL_EFFECTS` contract.
 *
 *  - Before dispatch: resolve each executor-owned subject to the PHYSICAL
 *    target the handler will write (`write-target.ts`, the same resolver the
 *    handler uses), validate it as a mutation, and capture its pre-image;
 *    refuse the call (fail closed) when an existing pre-image cannot be
 *    captured. Targets the sandbox rejects are never recorded.
 *  - Handler-owned mutations go through the context this plane hands out:
 *    `beforeWrite` (copy capture per file), `remove`/`move` (relocation —
 *    reversible at any size without copying), and `deliverableSink` for the
 *    deliverable writers. Every one honors the checkpoint verdict.
 *  - Calls that mutate outside checkpoint coverage (shell, installers, git
 *    working-tree ops) mark the run so /rewind warns about a partial restore.
 *  - After the call: entries for writes that never happened are pruned
 *    (`settleCall`); on success (or a structured partial success) post-write
 *    diagnostics, code-repair evaluation, revert fingerprints, and UI diffs.
 */

import { randomUUID } from "node:crypto";
import { mkdir, rename, rm } from "node:fs/promises";
import path from "node:path";

import type {
  CheckpointCoverage,
  CheckpointedMutation,
  RecordBeforeWriteOptions,
  RevertTransactionResult
} from "../../checkpoints/checkpoint-manager.js";
import type { ShellObservedChange, ShellRecordResult } from "../../checkpoints/checkpoint-types.js";
import type { CodeRepairSession } from "../../diagnostics/code-repair-session.js";
import {
  findCrossSessionWriteConflicts,
  formatCrossSessionWriteWarning,
  noteSessionFileWrite
} from "../workspace-write/session-write-conflict.js";
import { type ChatDeliverableScope } from "../../chat/chat-session-layout.js";
import { prepareDesignPageAssets } from "../../design/design-system-page-assets.js";
import { isToolResultFailure } from "../tool-result/tool-result-outcome.js";
import { versionArtifactPreImage } from "./handlers/artifact-manifest.js";
import { isHarnessOwnedPath } from "../../agent/policy/path-boundary-policy.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { resolveWorkspaceToolAbsPath } from "../../workspace/workspace-path-resolve.js";
import {
  extractWritePathsFromArgs,
  extractWrittenPathsFromResult,
  resolveToolCallEffects,
  toolCallMutatesOutsideCheckpoint,
  type ToolEffectSpec
} from "../tool-effects.js";
import { coerceFileContentArg } from "../../utils/tool-arg-utils.js";
import { notifyWorkspaceAgentEdit } from "./workspace-tools.js";
import {
  composeWriteResult,
  evaluateWrittenSubjects,
  isRegularFile,
  readTextOrNull
} from "./tool-write-evaluation.js";
import { resolveValidatedWriteTarget, writeTargetRoots } from "./write-target.js";
import {
  inContextFileUnder,
  resolveWorkspaceGrants,
  type SandboxRootSource
} from "./handlers/sandbox-roots.js";

/** Checkpoint sink as the executor sees it (CheckpointManager or a test double). */
export interface WritePlaneCheckpointSink {
  recordBeforeWrite(
    filePath: string,
    options?: RecordBeforeWriteOptions
  ): CheckpointCoverage | void;
  /** Relocating delete (see CheckpointManager.removeSubject). */
  removeSubject?(filePath: string, options?: RecordBeforeWriteOptions): CheckpointedMutation;
  /** Recorded move (see CheckpointManager.moveSubject). */
  moveSubject?(from: string, to: string, options?: RecordBeforeWriteOptions): CheckpointedMutation;
  /** Prune entries of one call whose write never happened. */
  settleCall?(callId: string): void;
  recordAfterWrite?(filePath: string): void;
  recordAfterWriteBatch?(filePaths: string[]): void;
  currentRunId?(): string | undefined;
  revertCurrentTransaction?(input: {
    runId?: string;
    paths?: string[];
    lastTransaction?: boolean;
    cause: string;
  }): RevertTransactionResult;
  /** Flags the run as shell-active so rewind can warn about partial restores. */
  markShellActivity?(): void;
  /** Records a settled shell command's ghost-snapshot changes (CheckpointManager). */
  recordShellChanges?: (changes: readonly ShellObservedChange[]) => ShellRecordResult;
  /** True when a tool write of this session left the path as it is now (shell attribution). */
  isToolAuthored?(absPath: string): boolean;
}

/** Write grants (the chat working folder) are extra write roots, checkpointed like the workspace. */
export interface WritePlaneDeps extends SandboxRootSource {
  workspaceRoot: string;
  chatDeliverableScope?: ChatDeliverableScope | null;
  /** Active skill owns visual output (write-target author profile parity). */
  skillOwnsOutput?: boolean;
  checkpointManager?: WritePlaneCheckpointSink;
  sessionId?: string;
  sessionWriteScope?: { repoRoot: string; onConflictWarning?: (warning: string) => void };
  noteSessionFileWriteBaseline?: (relPath: string, preWriteContent: string | null) => void;
  codeRepairSession?: CodeRepairSession;
  /** Every successful write, as a workspace-relative path (skill progressive disclosure). */
  noteDeliverableWrite?: (relPath: string) => void;
}

/** What a handler-owned writer receives from the plane. */
export interface HandlerWriteContext {
  /**
   * Call before writing each file (a physical path: workspace-relative or
   * absolute). Throws `CheckpointRefusedError` when the existing pre-image
   * cannot be captured — the handler must then not write it.
   */
  beforeWrite: (physicalPath: string) => void;
  /**
   * `beforeWrite` for the one sanctioned write to a project document kept In
   * context: `save_project_document {replaces}` on a document Mokun saved
   * itself (the handler checks that). Every other writer keeps the refusal.
   */
  beforeProjectDocumentReplace(absPath: string): void;
  /** Checkpointed delete of a validated absolute target. Throws `CheckpointRefusedError`. */
  remove(absPath: string, logical: string): Promise<void>;
  /** Checkpointed move between validated absolute targets. Throws `CheckpointRefusedError`. */
  move(fromAbs: string, toAbs: string, logical: { from: string; to: string }): Promise<void>;
  /** Sink handed to deliverable writers: same capture + refusal as `beforeWrite`. */
  deliverableSink: { recordBeforeWrite(filePath: string): void };
  /** A checkpoint sink is wired (restores are possible at all). */
  checkpointAvailable: boolean;
  /** Absolute targets this call touched outside checkpoint coverage. */
  uncoveredPaths: ReadonlySet<string>;
}

export class CheckpointRefusedError extends Error {
  constructor(
    readonly subject: string,
    readonly reason: string,
    hint?: string
  ) {
    super(
      `Refused: the current state of ${subject} cannot be checkpointed (${reason}), so this change could not be undone. Nothing was changed for it.${hint ? ` ${hint}` : ""}`
    );
    this.name = "CheckpointRefusedError";
  }
}

/** A mutation that would change a project document the project keeps In context. */
export class InContextFileRefusedError extends CheckpointRefusedError {
  constructor(subject: string, name: string) {
    super(subject, "project document");
    this.message = `${name} is a project document kept In context, which is read-only for Mokun. If Mokun saved it, write the changed version as a new file and call save_project_document {path, replaces: ${JSON.stringify(name)}}, which replaces its content; a document the user added stays read-only, so ask the user to take it out of context in the project's files first.`;
  }
}

/** Tool result for a refusal that escaped a handler. */
export function formatCheckpointRefusal(error: CheckpointRefusedError): string {
  if (error instanceof InContextFileRefusedError) {
    return JSON.stringify({ success: false, error: error.message });
  }
  return JSON.stringify({
    success: false,
    error: error.message,
    checkpoint_refused: { path: error.subject, reason: error.reason }
  });
}

interface WriteSubject {
  logical: string;
  physicalRel: string;
  abs: string;
}

/** Record a cross-session write + the checkpoint pre-image. Shared with shell governance. */
export function trackSessionWriteForCheckpoint(
  deps: WritePlaneDeps,
  relativePath: string,
  options?: RecordBeforeWriteOptions
): CheckpointCoverage | undefined {
  if (deps.sessionWriteScope && deps.sessionId) {
    const conflicts = findCrossSessionWriteConflicts({
      sessionId: deps.sessionId,
      repoRoot: deps.sessionWriteScope.repoRoot,
      effectiveRoot: deps.workspaceRoot,
      filePath: relativePath
    });
    const warning = formatCrossSessionWriteWarning(conflicts);
    if (warning) deps.sessionWriteScope.onConflictWarning?.(warning);
    noteSessionFileWrite({
      sessionId: deps.sessionId,
      repoRoot: deps.sessionWriteScope.repoRoot,
      effectiveRoot: deps.workspaceRoot,
      filePath: relativePath
    });
  }
  return deps.checkpointManager?.recordBeforeWrite(relativePath, options) ?? undefined;
}

function parseResult(result: string): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(result) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch (error) {
    noteSuppressedError("tool-write-plane.parseResult", error, "probe");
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
function writePartiallySucceeded(result: string): boolean {
  return parseResult(result)?.partial === true;
}

const REMOVE_HINT =
  "Delete smaller parts (individual files or subfolders) so each can be checkpointed, or ask the user to remove it — do not fall back to shell rm, which is never undoable.";

export class ToolWriteSession {
  private readonly subjects = new Map<string, WriteSubject>();
  private readonly executorSubjects: WriteSubject[] = [];
  private readonly preWriteContents = new Map<string, string | null>();
  private readonly uncovered = new Set<string>();
  private readonly callId = randomUUID();

  private constructor(
    private readonly deps: WritePlaneDeps,
    private readonly toolName: string,
    private readonly effects: ToolEffectSpec | undefined
  ) {}

  /**
   * Open the plane for one call. Returns a refusal string (the tool result)
   * when an executor-owned subject cannot be checkpointed.
   */
  static begin(
    deps: WritePlaneDeps,
    toolName: string,
    args: Record<string, unknown>,
    /** The shell effect plane covers this command's workspace changes (ghost snapshot). */
    options: { shellMutationCovered?: boolean } = {}
  ): { session: ToolWriteSession; refusal?: undefined } | { refusal: string } {
    const effects = resolveToolCallEffects(toolName, args);
    if (toolCallMutatesOutsideCheckpoint(toolName, args) && !options.shellMutationCovered) {
      deps.checkpointManager?.markShellActivity?.();
    }
    const session = new ToolWriteSession(deps, toolName, effects);
    if (effects?.checkpointedBy === "executor" && effects.checkpointMode !== "relocate") {
      const content = effects.contentArgument
        ? coerceFileContentArg(args[effects.contentArgument]).content
        : undefined;
      for (const logical of extractWritePathsFromArgs(toolName, args)) {
        let absPath: string;
        try {
          absPath = resolveValidatedWriteTarget(
            logical,
            session.targetContext(),
            effects.targetProfile ?? "author",
            content
          ).absPath;
        } catch (error) {
          noteSuppressedError("tool-write-plane.begin", error, "probe");
          // The handler resolves identically and reports the same rejection;
          // a target that is never written is never recorded.
          continue;
        }
        try {
          session.executorSubjects.push(session.capture(absPath, logical));
        } catch (error) {
          if (!(error instanceof CheckpointRefusedError)) throw error;
          deps.checkpointManager?.settleCall?.(session.callId);
          return { refusal: formatCheckpointRefusal(error) };
        }
      }
    }
    return { session };
  }

  private targetContext() {
    return {
      workspaceRoot: this.deps.workspaceRoot,
      grants: resolveWorkspaceGrants(this.deps),
      deliverableScope: this.deps.chatDeliverableScope ?? null,
      skillOwnsOutput: this.deps.skillOwnsOutput === true
    };
  }

  private checkpointOptions(extra: RecordBeforeWriteOptions = {}): RecordBeforeWriteOptions {
    return { writeRoots: writeTargetRoots(this.targetContext()), callId: this.callId, ...extra };
  }

  /** Context handed to handler-owned writers. */
  handlerContext(): HandlerWriteContext {
    return {
      beforeWrite: (physicalPath) => {
        this.capture(physicalPath, physicalPath);
      },
      beforeProjectDocumentReplace: (absPath) => {
        this.capture(absPath, absPath, { projectDocumentReplace: true });
      },
      remove: (absPath, logical) => this.remove(absPath, logical),
      move: (fromAbs, toAbs, logical) => this.move(fromAbs, toAbs, logical),
      deliverableSink: {
        recordBeforeWrite: (filePath) => {
          this.capture(filePath, filePath);
        }
      },
      checkpointAvailable: Boolean(this.deps.checkpointManager),
      uncoveredPaths: this.uncovered
    };
  }

  private subjectFor(physical: string, logical: string): WriteSubject {
    const abs = path.resolve(this.deps.workspaceRoot, physical);
    const rel = path.relative(this.deps.workspaceRoot, abs);
    const physicalRel = rel.startsWith("..") || path.isAbsolute(rel) ? abs : rel;
    return { logical, physicalRel, abs };
  }

  private register(subject: WriteSubject): WriteSubject {
    const existing = this.subjects.get(subject.physicalRel);
    if (existing) return existing;
    const before = readTextOrNull(subject.abs);
    this.preWriteContents.set(subject.physicalRel, before);
    this.deps.noteSessionFileWriteBaseline?.(subject.physicalRel, before);
    this.subjects.set(subject.physicalRel, subject);
    return subject;
  }

  /** The one check of project documents: capture, delete and move all pass through it. */
  private refuseInContextFile(abs: string, logical: string): void {
    const document = inContextFileUnder(abs, { grants: resolveWorkspaceGrants(this.deps) });
    if (document) throw new InContextFileRefusedError(logical, document.label);
  }

  /** Copy-capture one physical subject; throws when it must be refused. */
  private capture(
    physical: string,
    logical: string,
    options: { projectDocumentReplace?: boolean } = {}
  ): WriteSubject {
    const subject = this.subjectFor(physical, logical);
    if (!options.projectDocumentReplace) this.refuseInContextFile(subject.abs, logical);
    const existing = this.subjects.get(subject.physicalRel);
    if (existing) return existing;
    const coverage = trackSessionWriteForCheckpoint(
      this.deps,
      subject.physicalRel,
      this.checkpointOptions({ requireRestorable: true })
    );
    if (coverage?.status === "failed") {
      throw new CheckpointRefusedError(logical, coverage.reason ?? "snapshot failed");
    }
    if (coverage?.status === "untracked") this.uncovered.add(subject.abs);
    return this.register(subject);
  }

  private async remove(absPath: string, logical: string): Promise<void> {
    const subject = this.subjectFor(absPath, logical);
    this.refuseInContextFile(subject.abs, logical);
    const sink = this.deps.checkpointManager;
    if (sink?.removeSubject) {
      // Baseline first — the relocation moves the bytes away.
      this.register(subject);
      const { coverage, performed } = sink.removeSubject(
        subject.physicalRel,
        this.checkpointOptions()
      );
      if (coverage.status === "failed") {
        throw new CheckpointRefusedError(
          logical,
          coverage.reason ?? "relocation failed",
          REMOVE_HINT
        );
      }
      if (coverage.status === "untracked") this.uncovered.add(subject.abs);
      if (performed) return;
    } else if (sink) {
      this.capture(absPath, logical);
    } else {
      this.register(subject);
    }
    await rm(absPath, { recursive: true, force: true });
  }

  private async move(
    fromAbs: string,
    toAbs: string,
    logical: { from: string; to: string }
  ): Promise<void> {
    const from = this.subjectFor(fromAbs, logical.from);
    const to = this.subjectFor(toAbs, logical.to);
    this.refuseInContextFile(from.abs, logical.from);
    this.refuseInContextFile(to.abs, logical.to);
    const sink = this.deps.checkpointManager;
    if (sink?.moveSubject) {
      this.register(from);
      this.register(to);
      const { coverage, performed } = sink.moveSubject(
        from.physicalRel,
        to.physicalRel,
        this.checkpointOptions()
      );
      if (coverage.status === "failed") {
        throw new CheckpointRefusedError(logical.to, coverage.reason ?? "move not recorded");
      }
      if (coverage.status === "untracked") {
        this.uncovered.add(from.abs);
        this.uncovered.add(to.abs);
      }
      if (performed) return;
    } else if (sink) {
      this.capture(fromAbs, logical.from);
      this.capture(toAbs, logical.to);
    } else {
      this.register(from);
      this.register(to);
    }
    await mkdir(path.dirname(toAbs), { recursive: true });
    await rm(toAbs, { recursive: true, force: true });
    await rename(fromAbs, toAbs);
  }

  /** The handler threw: drop the entries of writes that never happened. */
  abandon(): void {
    this.deps.checkpointManager?.settleCall?.(this.callId);
  }

  /** Post-write plane: pruning, diagnostics, code repair, fingerprints, UI diffs. */
  async finish(result: string): Promise<string> {
    const settled = await this.settle(result);
    // Last, so the copies stay out of this call's diagnostics and diff: a
    // design project's page gets the design-system files it links next to it.
    if (writeSucceeded(result)) {
      this.noteDeliverableWrites(result);
      await this.versionEditedArtifacts();
      await this.prepareDesignPageAssets(result);
    }
    return settled;
  }

  private async settle(result: string): Promise<string> {
    this.deps.checkpointManager?.settleCall?.(this.callId);
    if (!writeSucceeded(result)) {
      // A structured partial success changed files: they stay model-revertable.
      if (writePartiallySucceeded(result)) this.recordPostWriteFingerprints(result);
      return result;
    }
    if (this.subjects.size === 0) {
      // Handler-owned writers report their subjects as structured writtenPaths.
      this.recordPostWriteFingerprints(result);
      return result;
    }
    const { workspaceRoot, codeRepairSession } = this.deps;
    const subjects = [...this.subjects.values()];
    let rolledBack = false;
    try {
      for (const subject of this.executorSubjects) {
        notifyWorkspaceAgentEdit(workspaceRoot, subject.physicalRel, this.deps.sessionId ?? "");
      }
      const evaluation = await evaluateWrittenSubjects({
        workspaceRoot,
        ...(codeRepairSession ? { codeRepairSession } : {}),
        // Deleted files and the moved-away side of a move have nothing to lint.
        subjects: this.effects?.postWriteDiagnostics
          ? subjects.filter((subject) => isRegularFile(subject.abs))
          : [],
        preWriteContents: this.preWriteContents
      });
      rolledBack = evaluation.rolledBack;
      if (rolledBack) {
        return `[tool ${this.toolName} failed: edit was rolled back]\n${evaluation.suffixParts.join("\n\n")}`;
      }
      this.recordPostWriteFingerprints(result);
      return composeWriteResult(
        result,
        evaluation,
        subjects.filter((subject) => this.showsDiffFor(subject)),
        this.preWriteContents
      );
    } catch (error) {
      console.warn("[tool-executor] post-write diagnostics failed:", error);
      if (!rolledBack) this.recordPostWriteFingerprints(result);
      return result;
    }
  }

  /**
   * A tool that writes no files of its own (a web read appending to the
   * research ledger) still checkpoints that harness bookkeeping, but its
   * diff is no change for the user: it stays out of the rail and out of the
   * stored turn.
   */
  private showsDiffFor(subject: WriteSubject): boolean {
    return this.effects?.writesFiles === true || !isHarnessOwnedPath(subject.physicalRel);
  }

  private noteDeliverableWrites(result: string): void {
    const note = this.deps.noteDeliverableWrite;
    if (!note) return;
    const written = new Set([...this.subjects.values()].map((subject) => subject.physicalRel));
    for (const path of extractWrittenPathsFromResult(result)) {
      written.add(
        this.subjectFor(resolveWorkspaceToolAbsPath(path, this.deps.workspaceRoot), path)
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
  private async versionEditedArtifacts(): Promise<void> {
    for (const subject of this.executorSubjects) {
      const before = this.preWriteContents.get(subject.physicalRel);
      if (before == null || !isRegularFile(subject.abs)) continue;
      if (readTextOrNull(subject.abs) === before) continue;
      try {
        await versionArtifactPreImage(this.deps.workspaceRoot, subject.abs, before, this.toolName);
      } catch (error) {
        noteSuppressedError("tool-write-plane.version-artifact", error, "best-effort");
      }
    }
  }

  /** Copies are checkpointed like any write (rewind removes them); a refused one is skipped. */
  private async prepareDesignPageAssets(result: string): Promise<void> {
    const written = [
      ...[...this.subjects.values()].map((subject) => subject.abs),
      ...extractWrittenPathsFromResult(result).map((written) =>
        resolveWorkspaceToolAbsPath(written, this.deps.workspaceRoot)
      )
    ];
    try {
      await prepareDesignPageAssets({
        workspaceRoot: this.deps.workspaceRoot,
        written,
        beforeCopy: (targetAbs) => {
          this.capture(targetAbs, targetAbs);
        }
      });
    } catch (error) {
      noteSuppressedError("tool-write-plane.design-page-assets", error, "best-effort");
    }
  }

  private recordPostWriteFingerprints(result: string): void {
    const physical = new Set(this.subjects.keys());
    for (const written of extractWrittenPathsFromResult(result)) {
      const abs = resolveWorkspaceToolAbsPath(written, this.deps.workspaceRoot);
      const subject = this.subjectFor(abs, written);
      physical.add(subject.physicalRel);
      // A handler-owned write is this session's own edit too: without the note the
      // file watcher calls it external and the next text edit is refused until a re-read.
      notifyWorkspaceAgentEdit(
        this.deps.workspaceRoot,
        subject.physicalRel,
        this.deps.sessionId ?? ""
      );
    }
    const sink = this.deps.checkpointManager;
    if (!sink) return;
    const paths = [...physical];
    if (paths.length === 0) return;
    if (sink.recordAfterWriteBatch) sink.recordAfterWriteBatch(paths);
    else for (const p of paths) sink.recordAfterWrite?.(p);
  }
}
