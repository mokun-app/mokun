import type { OpenAICompatibleGateway } from "../../../provider/openai-compatible-gateway.js";
import type { ProviderGateway } from "../../../models/provider-types.js";
import type { ModelRole } from "../../../models/types.js";
import type { AgentEventEmitter } from "../../events.js";
import type { ModelSelectionResult } from "../../sub-agent.js";
import type { CompactionWatermark } from "../../compaction-watermark.js";
import { retainedAnchorsOf } from "../../../sessions/compaction-checkpoint.js";
import type { CompactionFacts } from "../compaction-facts.js";
import type { HistoryCompactionHost } from "./history-compaction-window.js";
import type {
  CompactionProvenance,
  ContextRemovalKind
} from "../../turn/history/history-manager-types.js";

export type ManagedCompactionHost = HistoryCompactionHost & {
  cachedRequestContextIdentity: string;
};

interface CompactionHostWiring {
  orchestratorId: string;
  eventEmitter: AgentEventEmitter;
  gateway: ProviderGateway | OpenAICompatibleGateway;
  modelForRole: (role: ModelRole) => Promise<ModelSelectionResult>;
  gatewayForRole: ((role: ModelRole) => ProviderGateway | OpenAICompatibleGateway) | undefined;
  compactionWatermark: CompactionWatermark;
  buildRequestMessages: HistoryCompactionHost["buildRequestMessages"];
  notifyContextRemoved: (kind: ContextRemovalKind, reason: string) => void;
  compactionFacts: () => CompactionFacts | Promise<CompactionFacts>;
  activeSkillIds: () => ReadonlySet<string> | undefined;
  preCompactHook: (trigger: "manual" | "auto") => Promise<void>;
}

/** The fresh live-history state plus the callbacks compaction reaches the orchestrator through. */
export function createHistoryCompactionHost(wiring: CompactionHostWiring): ManagedCompactionHost {
  const { orchestratorId, eventEmitter } = wiring;
  return {
    messages: [],
    payloadShrinkBackup: null,
    stickyCompactionSummary: null,
    messageVersion: 0,
    historyStructureVersion: 0,
    cachedRequestMessages: undefined,
    cachedRequestContextIdentity: "",
    optimizationCheckpoint: null,
    // Last provider-reported `usage.prompt_tokens`: floors the compaction
    // trigger when the local tokenizer under-counts.
    lastProviderPromptTokens: undefined,
    // Monotonic count of semantic turns APPENDED over this conversation. Not
    // a live count of `messages`: compaction shrinks the list exactly when the
    // epoch gate needs to measure forward progress.
    semanticTurnClock: 0,
    lastModelBridgeTurnClock: null,
    lastCompactionProvenance: null,
    tokensAtLastStructuralCompaction: undefined,
    compactionWatermark: wiring.compactionWatermark,
    gateway: wiring.gateway,
    modelForRole: wiring.modelForRole,
    buildRequestMessages: wiring.buildRequestMessages,
    notifyContextRemoved: wiring.notifyContextRemoved,
    compactionFacts: wiring.compactionFacts,
    activeSkillIds: wiring.activeSkillIds,
    preCompactHook: wiring.preCompactHook,
    onCompactionActivity: (active, trigger) => {
      eventEmitter.emit({
        type: "compaction_activity",
        orchestratorId,
        active,
        ...(active ? { trigger } : {})
      });
    },
    onBridgeCommitted: (commit) => {
      eventEmitter.emit({
        type: "context_compacted",
        orchestratorId,
        trigger: commit.trigger,
        summary: commit.summary,
        bridgeSource: commit.bridgeSource,
        replacedMessages: commit.replacedMessages,
        retained: retainedAnchorsOf(commit.retained)
      });
    },
    ...(wiring.gatewayForRole !== undefined ? { gatewayForRole: wiring.gatewayForRole } : {})
  };
}

/** A copy of the last compaction's provenance a caller may keep. */
export function compactionProvenanceOf(host: ManagedCompactionHost): CompactionProvenance | null {
  const provenance = host.lastCompactionProvenance;
  if (!provenance) return null;
  return {
    bridgeFingerprint: provenance.bridgeFingerprint,
    replacedRange: [...provenance.replacedRange] as [number, number],
    decisions: [...provenance.decisions]
  };
}
