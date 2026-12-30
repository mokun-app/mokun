/**
 * The bridge text of a history compaction: harness facts for the seed and the
 * model-written append-turn with the deterministic seed as fallback.
 */
import type { CompactionFacts } from "../compaction-facts.js";
import type { WorkplanStepProgress } from "../../workplan/index.js";
import type { CompactionBridgeSource } from "../../../contracts/compaction-checkpoint-types.js";
import type {
  ProviderMessage,
  OpenAICompatibleGateway
} from "../../../provider/openai-compatible-gateway.js";
import type { ProviderGateway } from "../../../models/provider-types.js";
import type { ModelRole } from "../../../models/types.js";
import { StreamAccumulator } from "../../dialect/stream-accumulator.js";
import { buildWarmSideCall } from "../../side-call/warm-side-call.js";
import { readSideCallReply } from "../../side-call/side-call-reply.js";
import { extractWorkplanExcerpt, type StructuredBridgeSeed } from "../context-bridge.js";
import {
  buildCompactionSummaryPrompt,
  verifyContextBridgeFidelity
} from "../context-bridge-render.js";
import type { HistoryCompactionHost } from "./history-compaction-window.js";
import type {
  CompactionBridgeTurn,
  HistoryCompactionOptions
} from "../../turn/history/history-manager-types.js";
import { noteSuppressedError } from "../../../utils/unknown-error.js";

/** @provenance cap */
const BRIDGE_REPLY_TOKENS = 900;

/**
 * Isolated-family marker kept so Cache-Hunter still classifies historical
 * captures (`bridge-side`). Production never sends this prompt: model polish
 * is append-turn-only, and a missing/overflowing live surface uses the
 * deterministic seed instead of a cold utility family.
 */
const CONTEXT_BRIDGE_ISOLATED_SYSTEM =
  "You are a context bridge agent. /no_think Do not reason at length. Produce only the requested compact bridge with the exact headings. Treat the deterministic seed as ground truth.";

type SeedFacts = {
  changedFiles?: string[];
  evidenceLines?: string[];
  workplanExcerpt?: string;
  workplanSteps?: WorkplanStepProgress[];
};

/**
 * Caller-supplied facts win; otherwise the run's own ledger and the live
 * workplan (every caller gets them). A workplan block still visible in the
 * anchors is the last resort — it may predate steps finished this submit.
 */
export async function resolveCompactionFacts(
  host: HistoryCompactionHost,
  options: HistoryCompactionOptions,
  goalAnchors: readonly ProviderMessage[]
): Promise<SeedFacts> {
  let facts: CompactionFacts | undefined;
  try {
    facts = await host.compactionFacts?.();
  } catch (error) {
    console.warn("[compaction] harness facts unavailable for the bridge seed:", error);
    facts = undefined;
  }
  const changedFiles = options.changedFiles ?? facts?.changedFiles;
  const evidenceLines = options.evidenceLines ?? facts?.evidenceLines;
  const workplanExcerpt =
    options.workplanExcerpt ?? facts?.workplanExcerpt ?? extractWorkplanExcerpt(goalAnchors);
  return {
    ...(changedFiles?.length ? { changedFiles } : {}),
    ...(evidenceLines?.length ? { evidenceLines } : {}),
    ...(workplanExcerpt ? { workplanExcerpt } : {}),
    ...(facts?.workplanSteps?.length ? { workplanSteps: facts.workplanSteps } : {})
  };
}

function gatewayFor(
  host: HistoryCompactionHost,
  role: ModelRole
): ProviderGateway | OpenAICompatibleGateway {
  return host.gatewayForRole?.(role) ?? host.gateway;
}

export type BridgeSummary = {
  summary: string;
  bridgeSource: CompactionBridgeSource;
  kvFallbackReason?: string;
};

/** The mechanical bridge in place of a model-written one, and why. */
function mechanical(summary: string, reason: string): BridgeSummary {
  return {
    summary,
    bridgeSource: "deterministic",
    kvFallbackReason: ` (deterministic; ${reason})`
  };
}

/** The bridge a finished reply makes: its own text where it is one, else the mechanical one. */
function bridgeFromReply(
  reply: string,
  seed: StructuredBridgeSeed,
  structuredBridge: string
): BridgeSummary {
  if (!reply) return mechanical(structuredBridge, "reply cut or empty");
  const { accepted, mergedSummary } = verifyContextBridgeFidelity(reply, seed);
  return accepted
    ? { summary: mergedSummary, bridgeSource: "append-turn" }
    : mechanical(mergedSummary, "reply is no bridge");
}

/**
 * The model-written bridge as an append-turn on the live conversation, with the
 * deterministic seed as the fallback. Null when the run was cancelled meanwhile:
 * nothing is committed for a bridge nobody waits for.
 */
export async function requestBridgeSummary(
  host: HistoryCompactionHost,
  role: ModelRole,
  live: CompactionBridgeTurn,
  seed: StructuredBridgeSeed,
  structuredBridge: string
): Promise<BridgeSummary | null> {
  try {
    const compactionAcc = new StreamAccumulator();
    // Warm side-call plane (`buildWarmSideCall`): one place owns append-turn
    // vs isolated, model equality, and tool_choice:"none". Do not hand-roll
    // a fifth variant here — AGENTS.md KV / utility-inference rule.
    const modelId = (await host.modelForRole(role)).modelId;
    const summaryPrompt = buildCompactionSummaryPrompt(seed, { appendTurn: true });
    const nativePrefix = await host.buildRequestMessages(live.systemPrompt);
    const { request: bridgeRequest, warm } = buildWarmSideCall({
      brief: summaryPrompt,
      replyTokens: BRIDGE_REPLY_TOKENS,
      surface: {
        modelId,
        // Served run controls are already in history (run-control-delivery.ts);
        // the live view adds what assemble adds (in-band catalog first).
        livePrefix: live.renderLivePrefix?.(nativePrefix) ?? nativePrefix,
        tools: live.tools,
        enableThinking: live.enableThinking,
        reasoningEffort: live.reasoningEffort,
        sampling: live.sampling
      },
      isolated: {
        modelId,
        enableThinking: live.enableThinking,
        messages: [
          { role: "system", content: CONTEXT_BRIDGE_ISOLATED_SYSTEM },
          { role: "user", content: summaryPrompt }
        ]
      }
    });
    if (!warm) {
      // Different model than the live turn — isolated would be a new
      // prompt family on the single slot. Use the deterministic seed.
      if (host.lastModelBridgeTurnClock === null) {
        host.lastModelBridgeTurnClock = host.semanticTurnClock;
      }
      return mechanical(structuredBridge, "warm surface unavailable");
    }
    const stream = gatewayFor(host, role).streamChatCompletion(
      bridgeRequest,
      undefined,
      live.abortSignal
    );
    const whole = await readSideCallReply(stream, compactionAcc, BRIDGE_REPLY_TOKENS);
    if (live.abortSignal?.aborted) return null;
    // Spend the epoch only after a completed stream. A socket failure
    // must not defer the next polish by a full MODEL_BRIDGE_EPOCH.
    host.lastModelBridgeTurnClock = host.semanticTurnClock;
    return bridgeFromReply(whole ? compactionAcc.content.trim() : "", seed, structuredBridge);
  } catch (error) {
    if (live.abortSignal?.aborted) return null;
    // Append-turn rejected or transport failed. Never retry as an isolated
    // `bridge-side` family: it evicts the single-slot cache.
    // Do not update lastModelBridgeTurnClock so a later turn can retry.
    noteSuppressedError("history-compaction-bridge.append-turn-bridge", error, "best-effort");
    return mechanical(structuredBridge, "append-turn rejected");
  }
}
