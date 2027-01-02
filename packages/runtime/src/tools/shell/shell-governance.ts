import { realpathSync } from "node:fs";
import path from "node:path";

import {
  noteSessionShellWrites,
  openForeignWriteWindow
} from "../workspace-write/session-write-conflict.js";
import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import {
  beginShellGhost,
  settleShellGhost,
  type ShellCheckpointSink,
  type ShellGhostSettlement
} from "../../checkpoints/shell-ghost-checkpoint.js";
import { formatShellCheckpointUnavailable } from "../../checkpoints/checkpoint-shell-record.js";
import { disposeShellGhost, type ShellGhost } from "../../checkpoints/shell-ghost-snapshot.js";
import { appendShellEffects, shellEffectPaths, withoutNoiseShellEffects } from "./shell-effects.js";
import { isProvablyReadOnlyShellCommand } from "./shell-read-only.js";
import { unknownErrorMessage } from "../../utils/unknown-error.js";
import { parseNormalizedToolArguments } from "../../agent/dialect/tool-arg-normalize.js";
import { resolveEffectiveShellToolName } from "./shell-task-actions.js";
import { getShellManager } from "./shell-task-registry.js";

/**
 * Shell effect plane: a model-started command that may mutate the workspace
 * gets a ghost snapshot before it runs (`checkpoints/shell-ghost-*.ts`); when
 * it settles — in the foreground result, or for a background task at its
 * settle — what it changed is recorded into the current checkpoint run
 * (Files Changed, Undo, rewind) and reported to the model as effects plus
 * one short checkpoint line. Provably read-only commands are not snapshotted.
 */

/** A settlement started once — at the task's settle or at the first collection. */
interface PendingGhost {
  settle(): Promise<ShellGhostSettlement>;
  dispose(): void;
}

const pendingGhosts = new Map<string, PendingGhost>();

export interface ShellGovernanceContext {
  ghost?: ShellGhost;
  sink?: ShellCheckpointSink;
  /** Paths another parallel session wrote since the snapshot (not this command's). */
  wroteByOtherSession?: (absPath: string) => boolean;
  /** Registers the settled command's changes as this session's writes. */
  claimShellWrites?: (absPaths: readonly string[]) => void;
  /** Why the snapshot could not be taken (reported in the result). */
  unavailable?: string;
  /**
   * The command's workspace changes are covered (snapshotted, or it is
   * provably read-only): the write plane need not flag the run shell-active.
   */
  mutationCovered?: boolean;
}

/** Lifecycle handlers that can observe a background task reaching a terminal state. */
const TASK_COLLECT_HANDLERS = new Set(["shell_read", "shell_wait", "shell_kill"]);

function resolveArgs(
  toolCall: ProviderToolCall,
  normalizedArgs?: Record<string, unknown>
): Record<string, unknown> {
  if (normalizedArgs) return normalizedArgs;
  const raw = toolCall.function.arguments?.trim();
  return raw ? parseNormalizedToolArguments(raw) : {};
}

export async function prepareShellGovernance(input: {
  workspaceRoot: string;
  toolCall: ProviderToolCall;
  /** Canonical args from the executor choke point — preferred over re-parsing. */
  normalizedArgs?: Record<string, unknown>;
  /** Where the command's changes are recorded (the session's checkpoint manager). */
  checkpointSink?: ShellCheckpointSink;
  /** Cross-session write registry scope (`session-write-conflict.ts`). */
  sessionWrites?: { sessionId: string; repoRoot: string };
}): Promise<ShellGovernanceContext> {
  if (
    input.toolCall.function.name !== "shell_exec" &&
    input.toolCall.function.name !== "shell_start"
  ) {
    return {};
  }
  try {
    const parsed = resolveArgs(input.toolCall, input.normalizedArgs);
    const command = typeof parsed.command === "string" ? parsed.command : "";
    if (isProvablyReadOnlyShellCommand(command)) return { mutationCovered: true };
    const scope = input.sessionWrites;
    const effectiveRoot = realWorkspaceRoot(input.workspaceRoot);
    // Before the snapshot: what another session writes while it is taken may be missing from it.
    const wroteByOtherSession = scope && openForeignWriteWindow({ ...scope, effectiveRoot });
    const capture = await beginShellGhost(input.workspaceRoot);
    const sink = input.checkpointSink;
    if (!capture.ok) return { unavailable: capture.reason, ...(sink ? { sink } : {}) };
    return {
      ghost: capture.ghost,
      ...(sink ? { sink } : {}),
      ...(scope && wroteByOtherSession
        ? {
            wroteByOtherSession,
            claimShellWrites: (filePaths: readonly string[]) => {
              noteSessionShellWrites({ ...scope, effectiveRoot, filePaths });
            }
          }
        : {}),
      mutationCovered: typeof sink?.recordShellChanges === "function"
    };
  } catch (error) {
    console.warn("[shell-governance] snapshot preparation failed:", error);
    return { unavailable: unknownErrorMessage(error, "snapshot failed") };
  }
}

function pendingFor(ghost: ShellGhost, context: ShellGovernanceContext): PendingGhost {
  let settlement: Promise<ShellGhostSettlement> | null = null;
  const settleOnce = async (): Promise<ShellGhostSettlement> => {
    const settled = await settleShellGhost(ghost, context.sink, context.wroteByOtherSession);
    context.claimShellWrites?.(shellEffectPaths(settled));
    return settled;
  };
  return {
    settle: () => (settlement ??= settleOnce()),
    dispose: () => {
      if (!settlement) disposeShellGhost(ghost);
    }
  };
}

export async function finalizeShellGovernance(input: {
  workspaceRoot: string;
  toolCall: ProviderToolCall;
  normalizedArgs?: Record<string, unknown>;
  context: ShellGovernanceContext;
  output: string;
  onTouched?: (relativePath: string) => void;
}): Promise<string> {
  let output = input.output;
  try {
    const { ghost, unavailable } = input.context;
    const taskState = parseShellTaskState(output);
    if (unavailable) {
      output = `${output}\n${formatShellCheckpointUnavailable(unavailable)}`;
    }
    if (ghost) {
      const pending = pendingFor(ghost, input.context);
      if (taskState.taskId && !taskState.terminal) {
        const taskId = taskState.taskId;
        pendingGhosts.set(key(input.workspaceRoot, taskId), pending);
        trimPendingGhosts();
        // Record at the task's settle, whether or not the model ever collects it.
        getShellManager(input.workspaceRoot).whenSettled(taskId, (task) => {
          void pending.settle().then((settled) => {
            if (settled.note) task.checkpointNote = settled.note;
          });
        });
      } else {
        output = appendSettlement(input, await pending.settle(), output);
      }
    }

    const args = resolveArgs(input.toolCall, input.normalizedArgs);
    if (
      TASK_COLLECT_HANDLERS.has(resolveEffectiveShellToolName(input.toolCall.function.name, args))
    ) {
      const taskId = typeof args.task_id === "string" ? args.task_id : "";
      const pendingKey = key(input.workspaceRoot, taskId);
      const pending = pendingGhosts.get(pendingKey);
      if (pending && taskState.terminal) {
        pendingGhosts.delete(pendingKey);
        output = appendSettlement(input, await pending.settle(), output);
      }
    }
  } catch (error) {
    // Effect observation must never hide the command result.
    console.warn("[shell-governance] effect observation failed:", error);
  }
  return output;
}

function appendSettlement(
  input: Pick<Parameters<typeof finalizeShellGovernance>[0], "workspaceRoot" | "onTouched">,
  settled: ShellGhostSettlement,
  output: string
): string {
  const root = realWorkspaceRoot(input.workspaceRoot);
  const toRel = (abs: string) => path.relative(root, abs).split(path.sep).join("/");
  const effects = withoutNoiseShellEffects({
    touched: settled.touched.map(toRel),
    deleted: settled.deleted.map(toRel),
    broughtByGit: settled.broughtByGit.map(toRel)
  });
  for (const touchedPath of [...effects.touched, ...(effects.broughtByGit ?? [])])
    input.onTouched?.(touchedPath);
  const noted =
    settled.note && !output.includes(settled.note) ? `${output}\n${settled.note}` : output;
  return appendShellEffects(noted, effects);
}

/** Ghost paths are canonical (realpath) — relativize against the same identity. */
function realWorkspaceRoot(workspaceRoot: string): string {
  try {
    return realpathSync.native(path.resolve(workspaceRoot));
  } catch {
    return path.resolve(workspaceRoot);
  }
}

function parseShellTaskState(output: string): { taskId?: string; terminal: boolean } {
  try {
    const parsed = JSON.parse(output) as { task_id?: unknown; status?: unknown };
    return {
      ...(typeof parsed.task_id === "string" ? { taskId: parsed.task_id } : {}),
      terminal:
        typeof parsed.status === "string" &&
        ["completed", "failed", "killed", "error"].includes(parsed.status)
    };
  } catch {
    return { terminal: true };
  }
}

function key(workspaceRoot: string, taskId: string): string {
  return `${path.resolve(workspaceRoot)}\u0000${taskId}`;
}

function trimPendingGhosts(): void {
  if (pendingGhosts.size <= 100) return;
  const oldest = pendingGhosts.keys().next().value;
  if (!oldest) return;
  pendingGhosts.get(oldest)?.dispose();
  pendingGhosts.delete(oldest);
}
