/**
 * Presentation of tool calls while their arguments are still streaming:
 * the placeholder row, the live rail step, and the identity-stable updates
 * `AgentEventBridge` needs when every content event repeats every call.
 */
import type { AgentEventBridge } from "./agent-event-bridge.js";
import type { ContentAgentEvent } from "./events.js";
import { parseNormalizedToolArguments } from "../tools/tool-arg-normalize.js";
import { FINAL_ANSWER_TOOL_NAME } from "./orchestrator/structured-tool-mode.js";
import { buildToolPresentation, toolPresentationDisplayText } from "./presentation/index.js";
import { argumentStreamActivity } from "./presentation/live-turn-tracker.js";
import type { StepDesignDraft } from "./presentation/types.js";

type StreamingToolCall = NonNullable<ContentAgentEvent["toolCalls"]>[number];

function streamingToolCallKey(toolCall: {
  id?: string;
  function?: { name?: string; arguments?: string };
}): string | null {
  const name = toolCall.function?.name?.trim();
  if (!name) return null;
  return toolCall.id || `${name}:${toolCall.function?.arguments ?? ""}`;
}

/**
 * Arguments up to this size are re-parsed on every change; the cost is below the emit cadence.
 * @provenance design
 */
const STREAMED_ARGS_PARSE_ALWAYS_BELOW = 8_192;
/**
 * Past it, a growing write is re-parsed this often (and once more when the arguments close).
 * @provenance design
 */
const STREAMED_ARGS_PARSE_INTERVAL_MS = 500;
/**
 * Trailing characters of the raw arguments compared to tell whether a streamed call changed.
 * @provenance design
 */
const SIGNATURE_TAIL_CHARS = 32;

/**
 * What the last presented state of a streamed call was. Arguments only grow, so
 * (name, length, tail) tells an unchanged call without keeping a copy of them.
 */
export interface StreamedToolCallSignature {
  toolName: string;
  argsLength: number;
  argsTail: string;
  startedAt: number;
  parsedAt: number;
  /** Length of the arguments the last full parse (and so the rail) was built from. */
  parsedArgsLength: number;
  activity: string | undefined;
  designDraft: StepDesignDraft | undefined;
}

function sameStreamedCall(
  previous: StreamedToolCallSignature,
  toolName: string,
  rawArgs: string
): boolean {
  return (
    previous.toolName === toolName &&
    previous.argsLength === rawArgs.length &&
    previous.argsTail === rawArgs.slice(-SIGNATURE_TAIL_CHARS)
  );
}

function shouldParseStreamedArgs(previous: StreamedToolCallSignature, rawArgs: string): boolean {
  if (rawArgs.length < STREAMED_ARGS_PARSE_ALWAYS_BELOW) return true;
  if (rawArgs.trimEnd().endsWith("}")) return true;
  return Date.now() - previous.parsedAt >= STREAMED_ARGS_PARSE_INTERVAL_MS;
}

function publishStreamingTool(
  bridge: AgentEventBridge,
  toolCallId: string,
  toolName: string,
  parsedArgs: Record<string, unknown>,
  rawArgs: string,
  designDraft: StepDesignDraft | undefined
): void {
  const presentation = bridge.liveTurnTracker.upsertTool({
    toolCallId,
    toolName,
    args: parsedArgs,
    argsPreview: rawArgs.slice(0, 2048),
    streamedArgsChars: rawArgs.length,
    ...(designDraft ? { designDraft } : {})
  });
  bridge.syncLiveTurnPresentation(presentation);
}

/**
 * Between full parses of a long write only the live byte count and the design
 * draft can change what the rail shows; everything else comes from the last parse.
 */
function refreshStreamingToolActivity(
  bridge: AgentEventBridge,
  toolCall: StreamingToolCall,
  toolName: string,
  rawArgs: string,
  previous: StreamedToolCallSignature,
  parsedArgs: Record<string, unknown>
): void {
  const id = toolCall.id;
  const designDraft = bridge.designDraft?.observe(id, toolName, rawArgs);
  const activity = argumentStreamActivity(rawArgs.length);
  bridge.streamedToolCallSignatures.set(id, {
    ...previous,
    argsLength: rawArgs.length,
    argsTail: rawArgs.slice(-SIGNATURE_TAIL_CHARS),
    activity,
    designDraft
  });
  if (activity === previous.activity && designDraft === previous.designDraft) return;
  publishStreamingTool(bridge, id, toolName, parsedArgs, rawArgs, designDraft);
}

/**
 * The complete call arrived (`tool_call`): a long write whose last full parse
 * predates its final arguments is presented once more from the final ones.
 */
export function finalizeStreamedToolCall(
  bridge: AgentEventBridge,
  toolCallId: string,
  toolName: string,
  rawArgs: string,
  parsedArgs: Record<string, unknown>
): void {
  const previous = bridge.streamedToolCallSignatures.get(toolCallId);
  if (!previous || previous.parsedArgsLength === rawArgs.length) return;
  bridge.streamedToolCallSignatures.set(toolCallId, {
    ...previous,
    parsedArgsLength: rawArgs.length,
    parsedAt: Date.now()
  });
  const argsPreview = rawArgs.slice(0, 2048);
  const presentation = buildToolPresentation({
    toolName,
    args: parsedArgs,
    argsPreview,
    phase: "running",
    startedAt: previous.startedAt
  });
  bridge.store.updateToolPresentationByCallId(toolCallId, { argsPreview, presentation });
  publishStreamingTool(bridge, toolCallId, toolName, parsedArgs, rawArgs, previous.designDraft);
}

function upsertStreamingToolPresentation(
  bridge: AgentEventBridge,
  toolCall: StreamingToolCall
): void {
  const toolName = toolCall.function?.name?.trim();
  if (!toolName) return;
  const rawArgs = toolCall.function.arguments ?? "";
  const previous = toolCall.id ? bridge.streamedToolCallSignatures.get(toolCall.id) : undefined;
  if (previous && bridge.streamedToolCallPreviews.has(toolCall.id)) {
    if (sameStreamedCall(previous, toolName, rawArgs)) return;
    const lastArgs = bridge.toolCallArgs.get(toolCall.id);
    if (lastArgs && !shouldParseStreamedArgs(previous, rawArgs)) {
      refreshStreamingToolActivity(bridge, toolCall, toolName, rawArgs, previous, lastArgs);
      return;
    }
  }
  const parsedArgs = parseNormalizedToolArguments(rawArgs);
  const argsPreview = rawArgs.slice(0, 2048);
  const startedAt = previous?.startedAt ?? Date.now();
  const designDraft = toolCall.id
    ? bridge.designDraft?.observe(toolCall.id, toolName, rawArgs)
    : undefined;
  if (toolCall.id) {
    bridge.toolCallArgs.set(toolCall.id, parsedArgs);
    bridge.streamedToolCallSignatures.set(toolCall.id, {
      toolName,
      argsLength: rawArgs.length,
      argsTail: rawArgs.slice(-SIGNATURE_TAIL_CHARS),
      startedAt,
      parsedAt: Date.now(),
      parsedArgsLength: rawArgs.length,
      activity: argumentStreamActivity(rawArgs.length),
      designDraft
    });
  }
  const presentation = buildToolPresentation({
    toolName,
    args: parsedArgs,
    argsPreview,
    phase: "running",
    startedAt
  });

  if (toolCall.id && bridge.streamedToolCallPreviews.has(toolCall.id)) {
    bridge.store.updateToolPresentationByCallId(toolCall.id, { argsPreview, presentation });
    publishStreamingTool(bridge, toolCall.id, toolName, parsedArgs, rawArgs, designDraft);
    return;
  }

  const key = streamingToolCallKey(toolCall);
  if (!key || bridge.streamedToolCallPreviews.has(key)) {
    if (toolCall.id) {
      bridge.store.updateToolPresentationByCallId(toolCall.id, { argsPreview, presentation });
      publishStreamingTool(bridge, toolCall.id, toolName, parsedArgs, rawArgs, designDraft);
    }
    return;
  }
  bridge.streamedToolCallPreviews.add(key);
  if (toolCall.id) bridge.streamedToolCallPreviews.add(toolCall.id);

  bridge.store.applyToolMessage(
    toolPresentationDisplayText(presentation),
    toolName,
    toolCall.id,
    undefined,
    undefined,
    undefined,
    presentation
  );
  if (toolCall.id) {
    bridge.recordToolCallCreated(toolCall.id, toolName, rawArgs);
    publishStreamingTool(bridge, toolCall.id, toolName, parsedArgs, rawArgs, designDraft);
  }
  bridge.store.setActiveTool(toolName, toolCall.id ?? null);
}

export function presentStreamingToolCalls(
  bridge: AgentEventBridge,
  streamed: ContentAgentEvent["toolCalls"]
): void {
  // The synthetic `final_answer` is the answer itself, committed as the turn's
  // text: a row (and the stub that commits the preface before a tool row) would
  // show the same words as a second message.
  const toolCalls = streamed?.filter((call) => call.function?.name !== FINAL_ANSWER_TOOL_NAME);
  let willPresentNewTool = false;
  for (const toolCall of toolCalls ?? []) {
    const toolName = toolCall.function?.name?.trim();
    if (!toolName) continue;
    const key = streamingToolCallKey(toolCall);
    const idSeen = toolCall.id ? bridge.streamedToolCallPreviews.has(toolCall.id) : false;
    if (!idSeen && (!key || !bridge.streamedToolCallPreviews.has(key))) {
      willPresentNewTool = true;
      break;
    }
  }
  if (willPresentNewTool) {
    bridge.ensureTurnAssistantStubBeforeTools();
  }

  for (const toolCall of toolCalls ?? []) {
    upsertStreamingToolPresentation(bridge, toolCall);
  }
}
