/**
 * Run controls: model-facing steering of one submit. This module is the
 * set / retire API; per-turn selection is `run-controls-select.ts`, the write
 * path `run-controls-write.ts`, rendering `run-controls-render.ts`, and the
 * append-only history write `run-control-delivery.ts`.
 */

import { messageContentText } from "../../provider/openai-provider-types.js";
import type { ProviderMessage } from "../../provider/openai-compatible-gateway.js";
import type { OrchestratorHost } from "./phases/types.js";
import type { RunControlEntry, RunControlState } from "./phases/run-control-types.js";
import type { RunHandleHost } from "./host-run-state.js";
import type { SubmitInputHost } from "./host-submit-input-state.js";
import { isAttachmentContextBlock } from "../../provider/tail-volatility.js";
import { resolveRecoveryRunControl, resolveRunControlKey } from "./run-control-recovery.js";
import { resolveControlSignal, type ControlSignalKind } from "./control-arbitration.js";
import { createControlCanary, prepareControlInjection } from "../../utils/control-injection.js";
import { deliverControlsToHistory } from "./run-control-delivery.js";
import { enforceAutoKeyedRunControlCap } from "./run-control-pressure.js";
import {
  familyOfState,
  renderRunControlState,
  resolveHostSteering
} from "./run-controls-render.js";
import { retireStaleRecoveryControls, selectRunControls } from "./run-controls-select.js";
import { applyRunControl, makeRunControlEntry } from "./run-controls-write.js";
import type { RunControlKey } from "./run-control-keys.js";

/** Everything the run-control modules read or write on the host. */
export type RunControlHost = Pick<
  OrchestratorHost,
  "activeRunControls" | "controlDeliveries" | "history" | "policyEngine" | "traceRecorder"
> &
  RunHandleHost<"activeLoopCtx" | "beginControls" | "controlCanary"> &
  SubmitInputHost<"traceSubmitId">;

export interface RunControlOptions {
  oneShot?: boolean;
  ttlTurns?: number;
  /**
   * A mode the chat is in: written again with each user message while it lasts,
   * so its absence from a message means the mode is off. Delivery only; the
   * family still decides arbitration.
   */
  everyMessage?: boolean;
  /**
   * Arbitration family. Declare it for every reusable control family —
   * inferring it from the marker is the fallback for text that has not been
   * classified yet, and guessing it from prose can demote a recovery into
   * being dropped.
   */
  family?: ControlSignalKind;
  /** Channel-owned resolution predicate — see `RunControlEntry.isResolved`. */
  isResolved?: RunControlEntry["isResolved"];
}

export function beginRunControls(host: RunControlHost, messages: ProviderMessage[]): void {
  host.activeRunControls.clear();
  host.controlDeliveries.clear();
  host.run.beginControls(createControlCanary());
  messages.forEach((message, index) => {
    const rawContent = message.content;
    const rawText = messageContentText(rawContent);
    const key = `context:${index}`;
    const content =
      typeof rawContent === "string"
        ? prepareControlInjection(rawContent, { canary: host.run.controlCanary })
        : rawContent;
    const normalizedContent = messageContentText(content);
    const family = isAttachmentContextBlock(rawText, key) ? "informational_note" : undefined;
    const signal = resolveControlSignal({ key, content: rawText, family });
    host.activeRunControls.set(
      key,
      makeRunControlEntry(
        {
          kind: "control",
          content: normalizedContent,
          source: "submit-context",
          role: message.role === "user" ? "user" : "system"
        },
        signal
      )
    );
  });
  enforceAutoKeyedRunControlCap(host);
}

export function setRunControl(
  host: RunControlHost,
  key: RunControlKey,
  content: string,
  options?: RunControlOptions
): void {
  applyRunControl(host, key, content, options, options?.family);
}

export function setStructuredRunControl(
  host: RunControlHost,
  key: RunControlKey,
  state: RunControlState,
  options?: RunControlOptions
): void {
  const resolvedRecovery =
    state.kind === "recovery-mode"
      ? resolveRecoveryRunControl(host.run.activeLoopCtx, state, options)
      : undefined;
  if (state.kind === "recovery-mode" && !resolvedRecovery) {
    // A rejected replacement must not clear a still-live prior mode. Reconcile
    // against the context's actual active contract, not the rejected candidate.
    retireStaleRecoveryControls(host, host.run.activeLoopCtx?.activeRecoveryMode);
    return;
  }
  const resolvedState = resolvedRecovery?.state ?? state;
  let resolvedOptions = resolvedRecovery?.options ?? options;
  // RecoveryMode is a single active contract. A newer mode retires every
  // older model-facing recovery voice before it can survive in the tail.
  if (resolvedState.kind === "recovery-mode") {
    retireStaleRecoveryControls(host, resolvedState.mode);
  }
  // Attach even for oneShot: a deferred/unserved oneShot (byte-budget defer)
  // never increments timesServed, so it outlives `clearHighRungRecoveryEpisode`
  // until MAX_TURNS_ALIVE_UNSERVED. Predicate retirement is the channel owner.
  if (
    resolvedState.kind === "recovery-mode" &&
    !resolvedOptions?.isResolved &&
    host.run.activeLoopCtx?.activeRecoveryMode?.kind === resolvedState.mode.kind
  ) {
    resolvedOptions = {
      ...resolvedOptions,
      isResolved: (ctx) => ctx.activeRecoveryKind !== resolvedState.mode.kind
    };
  }
  const entry = applyRunControl(
    host,
    resolveRunControlKey(host, key, state, resolvedState),
    renderRunControlState(resolvedState, resolveHostSteering(host)),
    resolvedOptions,
    familyOfState(resolvedState)
  );
  if (entry) entry.state = resolvedState;
}

/**
 * Serve this turn's run controls: select them, then write the selected ones
 * append-only into history (`run-control-delivery.ts`). Returns the request
 * view with the newly written controls appended.
 */
export function withRunControls(
  host: RunControlHost,
  messages: ProviderMessage[]
): ProviderMessage[] {
  return deliverControlsToHistory(host, messages, selectRunControls(host));
}

/** Remove the control set under `key`; a key that is not set is left alone. */
export function clearRunControl(
  host: Pick<RunControlHost, "activeRunControls">,
  key: RunControlKey
): void {
  host.activeRunControls.delete(key);
}

/**
 * Mark a recovery run-control resolved so the next `withRunControls` drops it.
 * Call sites that clear the underlying recovery condition (anchor write landed,
 * etc.) must retire the dominant control or it starves verification_follow_ups
 * for the rest of the submit.
 */
export function retireRecoveryRunControl(host: RunControlHost, key: RunControlKey): void {
  const entry = host.activeRunControls.get(key);
  if (!entry) return;
  entry.resolved = true;
}
