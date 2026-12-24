/**
 * Submit-time gate for `sendMessage`: a chat whose persisted pick names a
 * model its provider does not offer (`code: "model_not_found"`), or that
 * resolves to no provider at all (`code: "provider_unselected"`), is rejected
 * before admission (`success: false`), so the composer keeps the text and every
 * client shows the `reason` it already renders for refused sends. Evidence
 * rules live in `models/model-availability.ts`; anything short of proof sends
 * normally.
 */

import { defaultProviderId } from "../../models/role-provider-policy.js";
import { checkModelAvailability, providerDisplayName } from "../../models/model-availability.js";
import type { ProviderFailureKind } from "../../provider/provider-error-copy.js";
import {
  PROVIDER_FAILURE_REMEDY,
  type ProviderFailureRemedy
} from "../../provider/provider-failure-remedy.js";
import {
  modelNotFoundNoticePhrase,
  providerUnselectedNoticePhrase
} from "../../provider/provider-errors.js";
import { renderBasePhrase } from "../../agent/presentation/display-catalog/render-phrase.js";
import type { DisplayPhrase } from "../../contracts/presentation-types.js";
import { unknownErrorMessage } from "../../utils/unknown-error.js";
import { failOpenBounds, withLearnedDeadline } from "../../utils/deadline.js";
import { opClass } from "../../utils/learned-deadline.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";

/**
 * Prior bound on the gate before admission, until the provider's listing has
 * latency samples. The only network path is the one confirming refresh when
 * the cached listing already says "absent"; a slow or hung provider must never
 * hold a send, so the gate fails open past it.
 * @provenance prior
 */
export const MODEL_PREFLIGHT_DEADLINE_MS = 3_000;

export interface ModelUnavailableRejection {
  success: false;
  reason: string;
  code: Extract<ProviderFailureKind, "model_not_found" | "provider_unselected">;
  /** Where the user fixes it (`remedyOfFailureKind(code)`). */
  remedy: ProviderFailureRemedy;
  /** Runtime-only: the IPC layer shows `reason` in the caller's UI language, then drops this. */
  displayPhrases: { reason: DisplayPhrase };
}

type PreflightDeps = Pick<IpcServerDeps, "store" | "getSettings" | "gatewayForProvider">;

export async function rejectUnavailableModel(
  deps: PreflightDeps
): Promise<ModelUnavailableRejection | undefined> {
  // Fail open: anything short of proof (error, timeout) sends normally.
  try {
    // An unchosen provider is a settings fact, not a probe: no deadline, no network.
    if (pickedProvider(deps) === "") return providerUnselected();
    return await withLearnedDeadline(
      opClass("preflight", "model-listing", pickedProvider(deps) ?? "none"),
      failOpenBounds(MODEL_PREFLIGHT_DEADLINE_MS),
      () => checkPick(deps),
      undefined
    );
  } catch (error) {
    console.warn(`[model-preflight] skipped: ${unknownErrorMessage(error)}`);
    return undefined;
  }
}

function providerUnselected(): ModelUnavailableRejection {
  const notice = providerUnselectedNoticePhrase();
  return {
    success: false,
    reason: renderBasePhrase(notice),
    code: "provider_unselected",
    remedy: PROVIDER_FAILURE_REMEDY.provider_unselected,
    displayPhrases: { reason: notice }
  };
}

/** Same pick resolution as the session's `main` gateway (`mainPickOf`). */
function pickedProvider(deps: PreflightDeps): string | undefined {
  const settings = deps.getSettings?.();
  if (!settings) return undefined;
  return deps.store.getState().activeProvider.trim() || defaultProviderId(settings);
}

async function checkPick(deps: PreflightDeps): Promise<ModelUnavailableRejection | undefined> {
  const provider = pickedProvider(deps);
  if (provider === undefined || !deps.gatewayForProvider) return undefined;
  const model = deps.store.getState().activeModel.trim();
  const verdict = await checkModelAvailability({
    provider,
    modelId: model,
    gateway: deps.gatewayForProvider(provider)
  });
  if (verdict !== "absent") return undefined;
  const notice = modelNotFoundNoticePhrase({ model, providerName: providerDisplayName(provider) });
  return {
    success: false,
    reason: renderBasePhrase(notice),
    code: "model_not_found",
    remedy: PROVIDER_FAILURE_REMEDY.model_not_found,
    displayPhrases: { reason: notice }
  };
}
