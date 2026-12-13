/**
 * Scripted provider fake + combined event recorder for loop scenarios.
 *
 * Scenarios assert event SEQUENCES and end state, never transcripts. The fake
 * never repairs anything: an exhausted script throws, malformed scripted
 * chunks stream exactly as written.
 */

import type {
  ChatCompletionChunk,
  ProviderMessage
} from "../../provider/openai-compatible-gateway.js";
import type { AgentEventEmitter } from "../events.js";
import type { ReplayTraceRecorder } from "../../replay/trace-recorder.js";
import type { ProviderUsageReport } from "../orchestrator/usage-ledger.js";

export type ScriptedToolCall = { name: string; arguments: unknown; id?: string };

export type ScriptedTurn =
  | { content: string; afterStream?: () => void }
  | { toolCalls: ScriptedToolCall[]; afterStream?: () => void }
  /** `usage` is reported through the request's telemetry callbacks after the chunks. */
  | { chunks: ChatCompletionChunk[]; usage?: ProviderUsageReport; afterStream?: () => void }
  /** Streams the chunks, then fails mid-stream (a provider error event after partial output). */
  | { chunks: ChatCompletionChunk[]; failWith: Error }
  | { throw: string };

export interface ScriptedRequest {
  model?: string;
  messages: ProviderMessage[];
  tools?: unknown;
  response_format?: unknown;
  [key: string]: unknown;
}

export function contentChunk(content: string): ChatCompletionChunk {
  return { choices: [{ index: 0, delta: { content }, finish_reason: null }] };
}

export function finishChunk(
  reason: "stop" | "tool_calls" | "length" = "stop"
): ChatCompletionChunk {
  return { choices: [{ index: 0, delta: {}, finish_reason: reason }] };
}

export function toolCallChunk(call: ScriptedToolCall, index = 0): ChatCompletionChunk {
  return {
    choices: [
      {
        index: 0,
        delta: {
          tool_calls: [
            {
              index,
              id: call.id ?? `scripted-${index}-${call.name}`,
              type: "function",
              function: {
                name: call.name,
                arguments:
                  typeof call.arguments === "string"
                    ? call.arguments
                    : JSON.stringify(call.arguments)
              }
            }
          ]
        } as never,
        finish_reason: null
      }
    ]
  };
}

function chunksForTurn(turn: ScriptedTurn): ChatCompletionChunk[] {
  if ("chunks" in turn) return turn.chunks;
  if ("content" in turn) return [contentChunk(turn.content), finishChunk("stop")];
  if ("toolCalls" in turn) {
    return [...turn.toolCalls.map((call, i) => toolCallChunk(call, i)), finishChunk("tool_calls")];
  }
  throw new Error("unreachable scripted turn shape");
}

export class ScriptedGateway {
  /** Every request object the orchestrator sent, in order. */
  readonly requests: ScriptedRequest[] = [];
  private turnIndex = 0;

  /**
   * Optional answer for harness utility turns (e.g. the context-bridge
   * append-turn) that does not consume a scripted model turn. Returning
   * undefined falls through to the strict script.
   */
  constructor(
    private readonly script: ScriptedTurn[],
    private readonly utilityReply?: (request: ScriptedRequest) => string | undefined
  ) {}

  get turnsServed(): number {
    return this.turnIndex;
  }

  async *streamChatCompletion(
    request: ScriptedRequest,
    callbacks?: { onProviderUsage?: (usage: ProviderUsageReport) => void }
  ): AsyncGenerator<ChatCompletionChunk> {
    // A network stream never answers within the caller's own tick.
    await Promise.resolve();
    this.requests.push(request);
    const utility = this.utilityReply?.(request);
    if (utility !== undefined) {
      yield contentChunk(utility);
      yield finishChunk("stop");
      return;
    }
    const turn = this.script[this.turnIndex];
    if (!turn) {
      throw new Error(
        `ScriptedGateway: script exhausted at turn ${this.turnIndex + 1} (scripted: ${this.script.length}). ` +
          "A scenario that streams more turns than scripted is a broken scenario."
      );
    }
    this.turnIndex++;
    if ("throw" in turn) {
      throw new Error(turn.throw);
    }
    for (const chunk of chunksForTurn(turn)) {
      yield chunk;
    }
    if ("usage" in turn && turn.usage) callbacks?.onProviderUsage?.(turn.usage);
    if ("failWith" in turn) throw turn.failWith;
    // Fires after stream end, before the orchestrator interprets/executes —
    // the exact "between stream end and tool batch" window.
    turn.afterStream?.();
  }
}

// ---------------------------------------------------------------------------
// Combined recorder: agent events + trace events in ONE ordered stream, so
// cross-stream ordering ("verifying before turn_ended") is assertable.
// ---------------------------------------------------------------------------

export interface RecordedLoopEvent {
  source: "agent" | "trace";
  type: string;
  [key: string]: unknown;
}

export interface LoopRecorder {
  readonly events: RecordedLoopEvent[];
  /** Pass as `config.traceRecorder` when constructing the orchestrator. */
  readonly traceRecorder: ReplayTraceRecorder;
  /** Subscribe to the orchestrator's event emitter after construction. */
  attach(eventEmitter: AgentEventEmitter): void;
  /** Events filtered to one source, preserving order. */
  ofSource(source: "agent" | "trace"): RecordedLoopEvent[];
  /** Index of the first event matching the predicate, -1 when absent. */
  indexOf(predicate: (event: RecordedLoopEvent) => boolean): number;
}

export function createLoopRecorder(): LoopRecorder {
  const events: RecordedLoopEvent[] = [];
  // Test plumbing: ReplayTraceRecorder is a concrete class; scenarios only
  // need record/flush, so a minimal fake is cast — this is NOT an outcome cast.
  const traceRecorder = {
    record: (event: { type: string }) => {
      events.push({ source: "trace", ...event } as RecordedLoopEvent);
    },
    noteModelToolCall: () => {},
    flush: async () => {}
  } as unknown as ReplayTraceRecorder;

  return {
    events,
    traceRecorder,
    attach(eventEmitter: AgentEventEmitter): void {
      eventEmitter.on((event) => {
        events.push({ source: "agent", ...event } as RecordedLoopEvent);
      });
    },
    ofSource(source) {
      return events.filter((event) => event.source === source);
    },
    indexOf(predicate) {
      return events.findIndex(predicate);
    }
  };
}
