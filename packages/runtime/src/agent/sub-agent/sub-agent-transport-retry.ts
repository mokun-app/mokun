import { gatewayEndpointUrl } from "../../models/serving-model-registry.js";
import { isRefusedByLocalServer } from "../../provider/openai-error-mapping.js";
import {
  extractRetryAfterMs,
  isServerNotServing,
  isTransientProviderError,
  resolveHostedTransportPolicy,
  resolveTransportRetryDelayMs,
  transportRecoveryLimit,
  TRANSPORT_RETRY_AFTER_MAX_MS
} from "../../provider/hosted-transport-policy.js";
import { delayMs } from "../../utils/abort-delay.js";
import { unknownErrorMessage } from "../../utils/unknown-error.js";
import { RECOVERY_BUDGETS, withLimit } from "../turn/run/recovery-budgets.js";
import { spendRecovery, type RecoverySpender } from "../turn/run/recovery-engine.js";
import type { SubAgentConfig } from "./types.js";

/**
 * Waits out a transient provider failure so the turn can be asked again, on the
 * budget and with the delays of the main loop's `retryAfterTransportFailure`.
 * Rethrows what waiting cannot help: another failure class, a stopped run, a
 * spent budget, a wait longer than Mokun waits.
 */
export async function waitOutTransportFailure(
  config: SubAgentConfig,
  recovery: RecoverySpender,
  error: unknown
): Promise<void> {
  if (config.abortSignal?.aborted) throw error;
  if (!isTransientProviderError(error) || isRefusedByLocalServer(error)) throw error;
  const retryAfterMs = extractRetryAfterMs(error);
  if (retryAfterMs !== undefined && retryAfterMs > TRANSPORT_RETRY_AFTER_MAX_MS) throw error;
  const endpoint = gatewayEndpointUrl(config.gateway);
  const policy = resolveHostedTransportPolicy(endpoint ? { baseUrl: endpoint } : undefined);
  const decision = spendRecovery(
    recovery,
    withLimit(RECOVERY_BUDGETS.transportStream, transportRecoveryLimit(policy, error)),
    {
      kind: "provider_retry",
      subject: "sub-agent provider transport failure",
      causeCode: "provider_stream_transport",
      cause: unknownErrorMessage(error),
      remedy: "discard the partial stream and retry the turn after backoff"
    }
  );
  config.recordRecovery?.(decision);
  if (!decision.allowed) throw error;
  await delayMs(
    resolveTransportRetryDelayMs({
      attempt: decision.attempt,
      policy,
      serverNotServing: isServerNotServing(error),
      ...(retryAfterMs !== undefined ? { retryAfterMs } : {})
    }),
    config.abortSignal
  );
}
