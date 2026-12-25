/**
 * Test sink for `addStructuredControl` that registers a `recovery-mode` control
 * through the same admission step production uses (`resolveRecoveryRunControl`),
 * so a recovery mode only becomes active when its control is registered.
 */
import { resolveRecoveryRunControl } from "./run-control-recovery.js";
import type { LoopTurnContext } from "./loop-turn/loop-turn-context.js";
import type { RunControlOptions } from "./run-controls.js";
import type { RunControlState } from "./phases/run-control-types.js";

export function armingStructuredControl(
  loopCtx: LoopTurnContext,
  onControl?: (key: string, state: RunControlState, options?: RunControlOptions) => void
): (key: string, state: RunControlState, options?: RunControlOptions) => void {
  return (key, state, options) => {
    const published =
      state.kind === "recovery-mode"
        ? resolveRecoveryRunControl(loopCtx, state, options)?.state
        : state;
    if (!published) return;
    if (options === undefined) onControl?.(key, published);
    else onControl?.(key, published, options);
  };
}
