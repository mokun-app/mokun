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
import type { RecordBeforeWriteOptions } from "../../../checkpoints/checkpoint-manager.js";
import { isHarnessOwnedPath } from "../../../workspace/harness-owned-paths.js";
import { reportWorkDone } from "../../../utils/tool-call-context.js";
import { noteSuppressedError } from "../../../utils/unknown-error.js";
import {
  extractWritePathsFromArgs,
  resolveToolCallEffects,
  toolCallMutatesOutsideCheckpoint,
  type ToolEffectSpec
} from "../../tool-effects.js";
import { coerceFileContentArg } from "../../../utils/tool-arg-utils.js";
import { notifyWorkspaceAgentEdit } from "../../workspace/workspace-tools.js";
import {
  composeWriteResult,
  evaluateWrittenSubjects,
  isRegularFile,
  readTextOrNull,
  type WriteEvaluation
} from "../../workspace-write/tool-write-evaluation.js";
import { resolveValidatedWriteTarget, writeTargetRoots } from "../../artifact/write-target.js";
import { inContextFileUnder, resolveWorkspaceGrants } from "../../sandbox-roots.js";
import type { WritePlaneCheckpointSink } from "../../write-plane-checkpoint-sink.js";
import {
  type HandlerWriteContext,
  CheckpointRefusedError,
  InContextFileRefusedError,
  formatCheckpointRefusal,
  type WritePlaneDeps,
  trackSessionWriteForCheckpoint
} from "./tool-write-context.js";
import {
  noteDeliverableWrites,
  prepareWrittenPageAssets,
  recordPostWriteFingerprints,
  versionEditedArtifacts,
  writePartiallySucceeded,
  writeSubject,
  writeSucceeded,
  type WriteSubject
} from "./tool-write-aftermath.js";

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
    const subject = writeSubject(this.deps.workspaceRoot, physical, logical);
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
    const subject = writeSubject(this.deps.workspaceRoot, absPath, logical);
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
    const from = writeSubject(this.deps.workspaceRoot, fromAbs, logical.from);
    const to = writeSubject(this.deps.workspaceRoot, toAbs, logical.to);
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
      noteDeliverableWrites(
        this.deps.workspaceRoot,
        this.subjects,
        result,
        this.deps.noteDeliverableWrite
      );
      await versionEditedArtifacts(
        this.deps.workspaceRoot,
        this.executorSubjects,
        this.preWriteContents,
        this.toolName
      );
      await prepareWrittenPageAssets(
        this.deps.workspaceRoot,
        this.subjects,
        result,
        (targetAbs) => {
          this.capture(targetAbs, targetAbs);
        }
      );
    }
    return settled;
  }

  private async settle(result: string): Promise<string> {
    this.deps.checkpointManager?.settleCall?.(this.callId);
    if (!writeSucceeded(result)) {
      // A structured partial success changed files: they stay model-revertable.
      if (writePartiallySucceeded(result)) this.recordFingerprints(result);
      return result;
    }
    if (this.subjects.size === 0) {
      // Handler-owned writers report their subjects as structured writtenPaths.
      this.recordFingerprints(result);
      return result;
    }
    const { workspaceRoot, codeRepairSession } = this.deps;
    const subjects = [...this.subjects.values()];
    let rolledBack = false;
    try {
      for (const subject of this.executorSubjects) {
        notifyWorkspaceAgentEdit(workspaceRoot, subject.physicalRel, this.deps.sessionId ?? "");
      }
      const compose = (evaluation: WriteEvaluation) =>
        composeWriteResult(
          result,
          evaluation,
          subjects.filter((subject) => this.showsDiffFor(subject)),
          this.preWriteContents
        );
      reportWorkDone(() => compose({ rolledBack: false, suffixParts: [], followUp: [] }));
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
      this.recordFingerprints(result);
      return compose(evaluation);
    } catch (error) {
      console.warn("[tool-executor] post-write diagnostics failed:", error);
      if (!rolledBack) this.recordFingerprints(result);
      return result;
    }
  }

  private recordFingerprints(result: string): void {
    recordPostWriteFingerprints(this.deps, this.subjects, result);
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
}

export type { WritePlaneCheckpointSink };
