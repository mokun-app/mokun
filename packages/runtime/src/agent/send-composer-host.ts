/**
 * Narrow host/context bag that AgentController hands to the extracted
 * `sendComposer` helper modules (`send-composer-chat-plan.ts`,
 * `send-composer-prompt.ts`, `send-composer-orchestrator.ts`,
 * `send-composer.ts`). Those modules must never import the `AgentController`
 * class itself (that would create an import cycle) — they only see this
 * interface, which AgentController satisfies by building a small object of
 * closures over its private state in `buildSendComposerHost()`.
 */

import type { AgentStore } from "./agent-store.js";
import type { AgentControllerDeps } from "./agent-controller.js";
import type { AgentOrchestrator } from "./orchestrator.js";
import type { AgentEventBridge } from "./agent-event-bridge.js";
import type { McpServerHold } from "../tools/mcp-server-hold.js";
import type { ToolDescriptor } from "./sub-agent.js";
import type { SteeredUserInput } from "./orchestrator/types.js";
import type { ToolDiagnostics } from "./prepare-tools.js";
import type { ContextEpochController } from "./context-epoch/controller.js";
import type { AmbientInputStore } from "./context-epoch/ambient-inputs.js";
import type { UntrustedContentLedger } from "./provenance/untrusted-content-ledger.js";

export interface SendComposerHost {
  readonly deps: AgentControllerDeps;
  readonly store: AgentStore;

  getPromptCache(): { key: string; prompt: string } | null;
  setPromptCache(cache: { key: string; prompt: string } | null): void;

  /** MCP servers the model loaded mid-session (`enable_mcp_server`), held until compaction. */
  getMcpServerHold(): McpServerHold;
  /**
   * Compaction structure rewrite: release MCP servers nobody used this epoch.
   * Cheap because compaction already paid the KV re-prefill.
   */
  pruneAutoSurfaceAtCompaction(): void;

  getCurrentOrchestrator(): AgentOrchestrator | null;
  setCurrentOrchestrator(orchestrator: AgentOrchestrator | null): void;
  getSessionOrchestrator(): AgentOrchestrator | null;
  setSessionOrchestrator(orchestrator: AgentOrchestrator | null): void;
  /** The session-owned untrusted-content ledger (see `ControllerSessionState.ledgerFor`). */
  getSessionLedger(sessionId: string): { ledger: UntrustedContentLedger; isNew: boolean };
  getSessionModeKey(): string | null;
  setSessionModeKey(key: string | null): void;

  /**
   * Session-scoped Context Epoch controller (ambient baseline + update notices).
   * Reset on conversation restore.
   */
  getContextEpochController(): ContextEpochController;
  getContextEpochAmbientInputs(): AmbientInputStore;
  resetContextEpochController(): void;

  /**
   * Take this conversation's endpoint KV slot for the submit (transition
   * save→restore|erase when another chat's state is in it).
   */
  acquireKvSlot(): Promise<void>;
  /** End the submit's hold; `save` persists the slot after a successful turn. Idempotent. */
  releaseKvSlot(options?: { save?: boolean }): void;

  getEventBridge(): AgentEventBridge | null;
  setEventBridge(bridge: AgentEventBridge | null): void;

  getEpoch(): number;
  incrementEpoch(): number;

  getTaskEnabledMcpServers(): Set<string>;
  /** Chat builtins the user switched off, loaded or not (`ControllerToolSurface.switchedOffChatTools`). */
  getSwitchedOffChatTools(): readonly ToolDescriptor[];
  /** Switched-off chat builtins this conversation ran — pinned from the next prepare on. */
  getLoadedChatTools(): Set<string>;
  /** Session-scoped composer MCP pins (not the settings pool). */
  getSessionComposerMcpPins(): Set<string>;

  getToolDiagnostics(): ToolDiagnostics;

  prepareTools(
    query: string,
    rerankReason?: string
  ): Promise<{ routerTools: ToolDescriptor[]; subAgentTools: ToolDescriptor[] }>;
  refreshToolsForActiveRun(query: string, reason: string): Promise<boolean>;
  resolveMcpUnavailableServers(): string[];
  flushComposerQueue(): Promise<void>;
  /** Steered queue items for the running agent (turn-boundary injection). */
  takeSteeredComposerInputs(): Promise<SteeredUserInput[]>;
  /** A steered item is waiting — read without taking it. */
  hasSteeredComposerInputs(): boolean;
}
