/**
 * Discovery-craft post-effects — arm/clear high-rung recovery from tool results.
 *
 * Pre-guards own blocking; this cluster covers handler-path rejections and
 * successful high-rung exits so RecoveryMode stays the single compliance voice.
 */

import { delegatedToolName } from "../../tools/tool-selectors.js";
import {
  buildDiscoveryCraftRecoveryMode,
  clearsHighRungDiscoveryRecovery,
  isDiscoveryCraftRejectionContent,
  requiresHighRungDiscovery,
  resolveHighRungExitTools,
  structuralPatternFromToolCall
} from "./discovery-craft-policy.js";
import {
  clearHighRungRecoveryEpisode,
  markHighRungRecoveryArmed
} from "./discovery-auto-locate.js";
import { browseStallWriteMode } from "./recovery-mode.js";
import type { PostEffectContext } from "./tool-call-post-effects-context.js";

export function applyDiscoveryCraftPostEffects(ctx: PostEffectContext): void {
  const { results, regularCalls, loopCtx, sink, registryToolNames, workspaceRoot } = ctx;
  const callsById = new Map(regularCalls.map((tc) => [tc.id, tc]));

  for (const result of results) {
    const tc = callsById.get(result.id);
    const effectiveName = delegatedToolName(result.name, tc?.function.arguments);
    if (effectiveName !== "workspace_search_structural") continue;
    if (!isDiscoveryCraftRejectionContent(result.content)) continue;
    const pattern = tc ? (structuralPatternFromToolCall(tc) ?? "") : "";
    // Registry-aware so the mode can only advertise exits that exist and that
    // the enforcing gate accepts.
    const mode = buildDiscoveryCraftRecoveryMode(pattern, registryToolNames ?? []);
    if (resolveHighRungExitTools(registryToolNames ?? []).length === 0) {
      // No exit on the wire — steer, never arm.
      const steered = browseStallWriteMode(mode);
      loopCtx.armRecoveryMode(steered);
      sink.addStructuredControl(
        "recovery-mode",
        { kind: "recovery-mode", mode: steered },
        { oneShot: true, ttlTurns: 3 }
      );

      continue;
    }
    loopCtx.armRecoveryMode(mode);
    markHighRungRecoveryArmed(loopCtx);
    sink.addStructuredControl(
      "recovery-mode",
      { kind: "recovery-mode", mode },
      { oneShot: true, ttlTurns: 3 }
    );
  }

  if (!requiresHighRungDiscovery(loopCtx.activeRecoveryMode)) return;

  for (const result of results) {
    const tc = callsById.get(result.id);
    if (
      !clearsHighRungDiscoveryRecovery(result.name, result.content, tc, registryToolNames, {
        workspaceRoot
      })
    ) {
      continue;
    }
    clearHighRungRecoveryEpisode(loopCtx);
    loopCtx.explore.rearmHighRungAutoLocate();
    return;
  }
}
