/**
 * Transcript replay — drive AgentOrchestrator with a scripted model gateway.
 *
 * Complements tool-args replay (`runToolArgsReplay`): that path re-runs recorded
 * tool calls through the airlock; this path runs the full orchestrator loop with
 * pre-scripted provider stream events (no live model).
 */

import type {
  ChatCompletionChunk,
  ChatCompletionRequest,
  ChatCompletionResponse,
  ProviderConfig,
  ProviderModel
} from "../provider/openai-compatible-gateway.js";
import type { ProviderGateway } from "../models/provider-types.js";
import { AgentOrchestrator } from "../agent/orchestrator/orchestrator.js";
import type { AgentOrchestratorConfig } from "../agent/orchestrator/types.js";
import type { ModelRole } from "../models/types.js";

/** One orchestrator turn's worth of streamed provider chunks. */
export type ScriptedTurn = readonly ChatCompletionChunk[];

export interface ScriptedProviderGatewayOptions {
  /** Queue of turns; each `streamChatCompletion` call consumes the next turn. */
  turns: readonly ScriptedTurn[];
}

/**
 * Minimal ProviderGateway that yields pre-scripted stream events.
 * `createChatCompletion` / `listModels` / `ping` are stubs for interface compliance.
 */
export class ScriptedProviderGateway implements ProviderGateway {
  private turnIndex = 0;
  private readonly turns: readonly ScriptedTurn[];

  constructor(options: ScriptedProviderGatewayOptions) {
    this.turns = options.turns;
  }

  listModels(_forceRefresh?: boolean): Promise<ProviderModel[]> {
    return Promise.resolve([{ id: "scripted", object: "model", ownedBy: "replay" }]);
  }

  createChatCompletion(_request: ChatCompletionRequest): Promise<ChatCompletionResponse> {
    return Promise.resolve({
      id: "scripted",
      model: "scripted",
      choices: [{ index: 0, message: { role: "assistant", content: "" }, finish_reason: "stop" }]
    });
  }

  async *streamChatCompletion(
    _request: ChatCompletionRequest,
    _telemetry?: unknown,
    _abortSignal?: AbortSignal
  ): AsyncGenerator<ChatCompletionChunk> {
    // A network stream never answers within the caller's own tick.
    await Promise.resolve();
    const turn = this.turns[this.turnIndex];
    this.turnIndex += 1;
    if (!turn) {
      throw new Error(
        `ScriptedProviderGateway: no scripted turn at index ${this.turnIndex - 1} (have ${this.turns.length})`
      );
    }
    for (const chunk of turn) {
      yield chunk;
    }
  }

  ping(): Promise<boolean> {
    return Promise.resolve(true);
  }

  updateConfig(_patch: Partial<Pick<ProviderConfig, "requestTimeoutMs" | "maxRetries">>): void {
    /* no-op */
  }

  /** How many scripted turns have been consumed. */
  get consumedTurns(): number {
    return this.turnIndex;
  }
}

/** Helpers for building scripted stream fixtures. */
export function contentChunk(content: string): ChatCompletionChunk {
  return {
    choices: [{ index: 0, delta: { content }, finish_reason: null }]
  };
}

export function finishChunk(
  finishReason: "stop" | "length" | "tool_calls" = "stop"
): ChatCompletionChunk {
  return {
    choices: [{ index: 0, delta: {}, finish_reason: finishReason }]
  };
}

export interface TranscriptReplayOptions {
  /** Pre-scripted provider turns (one entry per streamChatCompletion call). */
  turns: readonly ScriptedTurn[];
  /** User message submitted to the orchestrator. */
  userMessage: string;
  role?: ModelRole;
  systemPrompt?: string;
  workspaceRoot?: string;
  tools?: AgentOrchestratorConfig["tools"];
  /** Extra orchestrator config (modes below always win). */
  orchestrator?: Partial<
    Omit<
      AgentOrchestratorConfig,
      "gateway" | "finalQaGateMode" | "systemPrompt" | "tools" | "modelForRole"
    >
  >;
}

export interface TranscriptReplayResult {
  /** Final assistant text returned by `orchestrator.execute`. */
  finalText: string;
  gateway: ScriptedProviderGateway;
  orchestrator: AgentOrchestrator;
}

/**
 * Run one (or more) scripted turns through AgentOrchestrator.
 * Final QA scans are off (mock gateway).
 */
export async function runTranscriptReplay(
  options: TranscriptReplayOptions
): Promise<TranscriptReplayResult> {
  const gateway = new ScriptedProviderGateway({ turns: options.turns });
  const role = options.role ?? "main";
  const orchestrator = new AgentOrchestrator({
    gateway,
    systemPrompt: options.systemPrompt ?? "system",
    tools: options.tools ?? [],
    responseMode: "chat",
    enable_thinking: false,
    modelForRole: (r) =>
      Promise.resolve({ role: r, modelId: "scripted", source: "default" as const }),
    ...(options.workspaceRoot ? { workspaceRoot: options.workspaceRoot } : {}),
    ...(options.orchestrator ?? {}),
    // Skip host QA that needs real scans.
    finalQaGateMode: "off"
  });

  const finalText = await orchestrator.execute(options.userMessage, undefined, role);
  return { finalText, gateway, orchestrator };
}
