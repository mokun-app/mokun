/** The one way a refused provider request is sent again: arm the retry contract, roll the turn back. */

import type { RecoveryModeState } from "../../policy/recovery/recovery-mode.js";
import type { RecoveryEvent } from "../../turn/run/recovery-engine.js";
import { setStructuredRunControl, type RunControlHost } from "../run-controls.js";
import { rollbackTurnForRecovery } from "../turn-budget-rollback.js";
import { retryAfterRecovery } from "./complete-turn.js";
import type { StreamStopHost } from "./stream-turn-gates-shared.js";
import type { OrchestratorHost, StreamTurnOutcome, TurnContext } from "./types.js";

export type ProviderRetryHost = RunControlHost &
  Pick<OrchestratorHost, "recordRecovery" | "transitionTurn">;

export type RejectionRetryHost = ProviderRetryHost &
  StreamStopHost &
  Pick<OrchestratorHost, "history">;

/** Arms the provider-retry contract, then rolls the turn back for another model call. */
export function retryProviderRequest(
  host: ProviderRetryHost,
  tctx: TurnContext,
  recovery: RecoveryEvent,
  mode: RecoveryModeState,
  evidence: string,
  reason: string
): StreamTurnOutcome {
  setStructuredRunControl(
    host,
    "provider-retry",
    { kind: "recovery-mode", mode, evidence },
    {
      oneShot: true
    }
  );
  const retry = retryAfterRecovery(recovery);
  rollbackTurnForRecovery(tctx.loopCtx, retry);
  host.transitionTurn("assembling", reason);
  return retry;
}
