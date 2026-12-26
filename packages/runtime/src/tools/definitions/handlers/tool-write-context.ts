/** The write plane's inputs, what it hands to handler-owned writers, and the refusals it raises. */

import type {
  CheckpointCoverage,
  RecordBeforeWriteOptions
} from "../../../checkpoints/checkpoint-manager.js";
import type { CodeRepairSession } from "../../../diagnostics/code-repair-session.js";
import {
  findCrossSessionWriteConflicts,
  formatCrossSessionWriteWarning,
  noteSessionFileWrite
} from "../../workspace-write/session-write-conflict.js";
import { type ChatDeliverableScope } from "../../../workspace/chat-session-layout.js";
import { type SandboxRootSource } from "../../sandbox-roots.js";
import type { WritePlaneCheckpointSink } from "../../write-plane-checkpoint-sink.js";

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
