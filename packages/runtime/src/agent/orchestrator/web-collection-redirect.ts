/**
 * Redirect browser/static-fetch detours toward the `web_fetch` collection mode when collection
 * context is active. Host-first wrapper around `web-collection-policy`.
 */

import type { ProviderToolCall } from "../../provider/openai-compatible-gateway.js";
import { isBrowserQaToolName } from "../qa-gate.js";
import {
  isWebFetchCollectionCall,
  resolveWebCollectionContext,
  shouldRedirectWebCollectionDetour,
  webCollectionBrowserFallbackInstruction,
  webCollectionInstruction
} from "./web-collection-policy.js";
import type { OrchestratorHost } from "./phases/types.js";
import type { SubmitWebIntent } from "../task-harness/task-harness-types.js";
import { recoveryCount, type RecoveryFacadeHost } from "./recovery/recovery-facade.js";
import type { RecoveryEvent } from "../turn/run/recovery-engine.js";
import type { SubmitCountersHost } from "./host-submit-counters-state.js";
import { spendRecovery } from "../turn/run/recovery-engine.js";
import { RECOVERY_BUDGETS } from "../turn/run/recovery-budgets.js";

export interface WebCollectionDetourRedirectInput {
  /** Submit snapshot (`TaskHarnessContext.webIntent`). */
  webIntent: SubmitWebIntent;
  toolCalls: ProviderToolCall[];
  webCollectionAlreadyRan: boolean;
  dynamicBrowserRecommended: boolean;
  usesStaticWebFetch: boolean;
  discardTurn: () => void;
}

export type WebCollectionRedirectHost = RecoveryFacadeHost &
  Pick<OrchestratorHost, "registry" | "recordRecovery" | "setRunControl"> &
  SubmitCountersHost<"webCollectionBrowserFallbackNotified" | "noteWebCollectionFallback">;

/** Tell the model once per submit that collection already ran and the browser is the fallback. */
export function noteWebCollectionFallbackOnce(
  host: Pick<OrchestratorHost, "setRunControl"> &
    SubmitCountersHost<"webCollectionBrowserFallbackNotified" | "noteWebCollectionFallback">
): void {
  if (host.submitCounters.webCollectionBrowserFallbackNotified) return;
  host.submitCounters.noteWebCollectionFallback();
  host.setRunControl("web-collection-fallback", webCollectionBrowserFallbackInstruction(), {
    oneShot: true
  });
}

export function maybeRedirectWebCollectionDetour(
  host: WebCollectionRedirectHost,
  input: WebCollectionDetourRedirectInput
): RecoveryEvent | null {
  const hasWebCollectionContext = resolveWebCollectionContext({
    hasWebFetchTool: host.registry.has("web_fetch"),
    webIntent: input.webIntent
  });
  const usesBrowserQaTool = input.toolCalls.some((tc) => isBrowserQaToolName(tc.function.name));

  if (
    shouldRedirectWebCollectionDetour({
      hasWebCollectionContext,
      webCollectionAlreadyRan: input.webCollectionAlreadyRan,
      dynamicBrowserRecommended: input.dynamicBrowserRecommended,
      detourRedirectCount: recoveryCount(
        host,
        RECOVERY_BUDGETS.webCollectionDetour.budgetKey,
        "submit"
      ),
      toolCallsIncludeWebFetchCollection: input.toolCalls.some(isWebFetchCollectionCall),
      usesStaticWebFetch: input.usesStaticWebFetch,
      usesBrowserQaTool
    })
  ) {
    const recovery = spendRecovery(host, RECOVERY_BUDGETS.webCollectionDetour, {
      kind: "loop_recovery",
      subject: "web collection detour",
      causeCode: "web_collection_detour",
      cause: "the model chose static fetch or browser observation before web_fetch collection mode",
      remedy: "discard the detour and require web_fetch with mode=collect"
    });
    if (!recovery.allowed) return null;
    input.discardTurn();
    host.setRunControl("web-collection-detour", webCollectionInstruction(), { ttlTurns: 3 });
    return recovery;
  }

  if (hasWebCollectionContext && input.webCollectionAlreadyRan && usesBrowserQaTool) {
    noteWebCollectionFallbackOnce(host);
  }

  return null;
}
