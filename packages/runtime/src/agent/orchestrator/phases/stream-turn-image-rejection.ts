/**
 * A request the provider refused because of its images: the serving load takes
 * none, or one has too many pixels. Both go on without the pictures.
 */

import type { ServingCapabilityIdentity } from "../../../models/request-context-identity.js";
import { recordLearnedVisionServingUnavailable } from "../../../models/vision-serving-capability.js";
import { unknownErrorMessage } from "../../../utils/unknown-error.js";
import { buildProviderRetryRecoveryMode } from "../../policy/recovery/recovery-mode.js";
import { RECOVERY_BUDGETS, forSubject } from "../../turn/run/recovery-budgets.js";
import { spendRecovery, type RecoveryIncident } from "../../turn/run/recovery-engine.js";
import { stopAfterExhaustedStreamRecovery } from "./stream-turn-gates-shared.js";
import { retryProviderRequest, type RejectionRetryHost } from "./stream-turn-provider-retry.js";
import type { StreamTurnOutcome, TurnContext } from "./types.js";

type ImagelessRetry = Record<"told" | "shown", string> & {
  incident: RecoveryIncident;
  stripReason?: string;
};

/** Spends `budget`, removes the pictures from the history and sends the same turn again. */
function retryWithoutImages(
  host: RejectionRetryHost,
  tctx: TurnContext,
  budget: Parameters<typeof spendRecovery>[1],
  why: ImagelessRetry,
  learn?: () => void
): StreamTurnOutcome {
  const recovery = spendRecovery(host, budget, why.incident);
  if (!recovery.allowed) {
    return stopAfterExhaustedStreamRecovery(host, tctx, { cause: "provider_rejection" });
  }
  learn?.();
  host.history.stripImageAttachments(why.stripReason);
  const mode = buildProviderRetryRecoveryMode(why.told);
  return retryProviderRequest(
    host,
    tctx,
    recovery,
    mode,
    why.shown,
    `${why.incident.causeCode}_retry`
  );
}

/** Vision serving: this load has no projector. Learn-once, strip images, retry text-only. */
export function retryWithoutImageInput(
  host: RejectionRetryHost,
  tctx: TurnContext,
  error: unknown,
  identity: ServingCapabilityIdentity | undefined
): StreamTurnOutcome {
  const { selectedModel } = tctx;
  const budget = forSubject(RECOVERY_BUDGETS.visionServing, selectedModel);
  const why: ImagelessRetry = {
    incident: {
      kind: "provider_retry",
      subject: "image input unsupported on serving load",
      causeCode: "provider_vision_serving",
      cause: unknownErrorMessage(error),
      remedy: "strip image_url blocks and retry without multimodal content"
    },
    told: "The provider rejected the previous request because image input is not supported on this serving load (e.g. missing mmproj).",
    shown:
      "Mokun learned this load is text-only for vision, stripped image attachments, and is retrying."
  };
  return retryWithoutImages(host, tctx, budget, why, () =>
    recordLearnedVisionServingUnavailable(selectedModel, identity)
  );
}

/** The model takes images, but one has too many pixels: nothing is learned about the model. */
export function retryWithoutOversizedImages(
  host: RejectionRetryHost,
  tctx: TurnContext,
  error: unknown
): StreamTurnOutcome {
  const budget = forSubject(RECOVERY_BUDGETS.imageTooLarge, tctx.loopCtx.output.turnCount);
  return retryWithoutImages(host, tctx, budget, {
    incident: {
      kind: "provider_retry",
      subject: "image larger than the provider accepts",
      causeCode: "provider_image_too_large",
      cause: unknownErrorMessage(error),
      remedy: "strip image_url blocks and retry the same turn"
    },
    stripReason: "the provider refused an image as too large",
    told: "The provider refused the previous request because an image in it has too many pixels. The images were removed; to look at one again, open a scaled-down copy.",
    shown: "Mokun removed images the provider refused as too large and is retrying."
  });
}
