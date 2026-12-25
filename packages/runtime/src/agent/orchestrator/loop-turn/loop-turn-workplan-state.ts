import type { SlicePlanState } from "../../workplan/slice-orchestrator.js";
import type { WorkplanEpoch } from "../../workplan/types.js";

/** The run's plan: the slice plan being worked through and the workplan epoch behind it. */
export class WorkplanRunState {
  private slicePlan: SlicePlanState | null = null;
  private epoch: WorkplanEpoch | null = null;
  private toolCalled = false;

  get slicePlanState(): SlicePlanState | null {
    return this.slicePlan;
  }

  /**
   * Active workplan epoch for this submit (prompt + phase-aware stalls).
   * Not a write authority — progress for verify remains evidence-projected.
   */
  get activeWorkplanEpoch(): WorkplanEpoch | null {
    return this.epoch;
  }

  /** True once the model called `workplan` this session (compaction facts show the plan only then). */
  get toolCalledThisSession(): boolean {
    return this.toolCalled;
  }

  /** The slice plan as resolved at submit start, advanced by evidence, or replaced by a `workplan` call. */
  setSlicePlan(state: SlicePlanState | null): void {
    this.slicePlan = state;
  }

  /** The workplan epoch this submit works against. */
  setEpoch(epoch: WorkplanEpoch | null): void {
    this.epoch = epoch;
  }

  /** The model used the `workplan` tool. */
  noteToolCalled(): void {
    this.toolCalled = true;
  }
}
