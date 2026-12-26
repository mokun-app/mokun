import type {
  CheckpointCoverage,
  CheckpointedMutation,
  RecordBeforeWriteOptions,
  RevertTransactionResult
} from "../checkpoints/checkpoint-manager.js";
import type { ShellObservedChange, ShellRecordResult } from "../checkpoints/checkpoint-types.js";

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
