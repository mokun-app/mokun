import type { SinkGuard } from "../provenance/sink-guard.js";
import type { LoopTurnContext } from "./loop-turn/loop-turn-context.js";

/**
 * The handles of the run in flight: its abort slot, its loop context, the
 * run-control canary, and the sink guard that judges what its steps leave on disk.
 */
export class RunHandleState {
  private guard: SinkGuard | undefined;
  private abort: AbortController | null = null;
  private loopCtx: LoopTurnContext | undefined;
  private canary: string | null = null;
  private recoverySubmitId = "";

  /** Set once, when the orchestrator is built. */
  get sinkGuard(): SinkGuard {
    if (!this.guard) throw new Error("sink guard read before the orchestrator was built");
    return this.guard;
  }

  attachSinkGuard(guard: SinkGuard): void {
    this.guard = guard;
  }

  get abortController(): AbortController | null {
    return this.abort;
  }

  /** Live run state, set by `run-loop.ts` for the duration of a submit. */
  get activeLoopCtx(): LoopTurnContext | undefined {
    return this.loopCtx;
  }

  /**
   * Per-submit canary planted in ephemeral / run-control injections. Used by
   * the answer-channel echo gate to tripwire remanifested harness text.
   */
  get controlCanary(): string | null {
    return this.canary;
  }

  get activeRecoverySubmitId(): string {
    return this.recoverySubmitId;
  }

  /** The run (or a user-initiated compaction) takes the abort slot; `cancel()` aborts what holds it. */
  holdAbort(controller: AbortController): AbortController {
    this.abort = controller;
    return controller;
  }

  /** The run or compaction that held the abort slot is done. */
  releaseAbort(): void {
    this.abort = null;
  }

  /** The submit's loop context is live for the phases and the controller. */
  attachLoopCtx(loopCtx: LoopTurnContext): void {
    this.loopCtx = loopCtx;
  }

  /** The submit's loop context ends with the run. */
  detachLoopCtx(): void {
    this.loopCtx = undefined;
  }

  /** A new run-control set starts under a fresh canary. */
  beginControls(canary: string): void {
    this.canary = canary;
  }

  /** The run's controls are gone, so is their canary. */
  clearControlCanary(): void {
    this.canary = null;
  }

  /** The submit scope that recovery budgets are keyed to. */
  adoptRecoverySubmitId(id: string): void {
    this.recoverySubmitId = id;
  }
}

/** A host seen through the part of the run handles a consumer reads or calls. */
export interface RunHandleHost<K extends keyof RunHandleState> {
  readonly run: Pick<RunHandleState, K>;
}
