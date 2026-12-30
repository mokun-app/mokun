/** `tool_call` / `tool_progress` event handling for `AgentEventBridge` — streamed tool preview and live progress. */
import type { AgentEventBridge } from "./agent-event-bridge.js";
import type { ToolCallAgentEvent, ToolProgressAgentEvent } from "../events.js";
import { parseNormalizedToolArguments } from "../dialect/tool-arg-normalize.js";
import { finalizeStreamedToolCall } from "./event-bridge-streaming-tools.js";
import { buildToolPresentation, toolPresentationDisplayText } from "../presentation/index.js";
import { resolveStepTarget } from "../presentation/resolve-step-target.js";

/** The call's arguments are complete: its rail step names the file the tool now reads or writes. */
function markStepTarget(
  bridge: AgentEventBridge,
  toolCallId: string,
  toolName: string,
  args: Record<string, unknown>
): boolean {
  const resolved = resolveStepTarget(toolName, args, {
    workspaceRoot: bridge.workspaceRoot ?? "",
    grants: bridge.fileLinkGrants()
  });
  return bridge.liveTurnTracker.setResolvedPath(toolCallId, resolved);
}

function handleGenericToolCall(bridge: AgentEventBridge, callEvent: ToolCallAgentEvent): void {
  const parsedArgs = callEvent.arguments ? parseNormalizedToolArguments(callEvent.arguments) : {};
  if (callEvent.toolCallId) {
    bridge.toolCallArgs.set(callEvent.toolCallId, parsedArgs);
  }
  const staged = bridge.designStage?.noteToolCall(callEvent.toolName, parsedArgs) === true;
  const alreadyPreviewed =
    (callEvent.toolCallId && bridge.streamedToolCallPreviews.has(callEvent.toolCallId)) ||
    bridge.streamedToolCallPreviews.has(`${callEvent.toolName}:${callEvent.arguments ?? ""}`);
  if (!alreadyPreviewed) {
    bridge.ensureTurnAssistantStubBeforeTools();
    const presentation = buildToolPresentation({
      toolName: callEvent.toolName,
      args: parsedArgs,
      argsPreview: (callEvent.arguments ?? "").slice(0, 2048),
      phase: "running",
      startedAt: Date.now()
    });
    bridge.store.applyToolMessage(
      toolPresentationDisplayText(presentation),
      callEvent.toolName,
      callEvent.toolCallId,
      undefined,
      undefined,
      undefined,
      presentation
    );
    if (callEvent.toolCallId) {
      bridge.recordToolCallCreated(
        callEvent.toolCallId,
        callEvent.toolName,
        callEvent.arguments ?? ""
      );
      bridge.liveTurnTracker.upsertTool({
        toolCallId: callEvent.toolCallId,
        toolName: callEvent.toolName,
        args: parsedArgs,
        argsPreview: (callEvent.arguments ?? "").slice(0, 2048)
      });
      markStepTarget(bridge, callEvent.toolCallId, callEvent.toolName, parsedArgs);
      bridge.syncLiveTurnPresentation();
    }
  } else if (callEvent.toolCallId) {
    bridge.recordToolCallCreated(
      callEvent.toolCallId,
      callEvent.toolName,
      callEvent.arguments ?? ""
    );
    finalizeStreamedToolCall(
      bridge,
      callEvent.toolCallId,
      callEvent.toolName,
      callEvent.arguments ?? "",
      parsedArgs
    );
    bridge.designDraft?.end(callEvent.toolCallId);
    const started = bridge.liveTurnTracker.startTool(callEvent.toolCallId);
    const streamEnded = bridge.liveTurnTracker.endArgumentStream(callEvent.toolCallId);
    const targeted = markStepTarget(bridge, callEvent.toolCallId, callEvent.toolName, parsedArgs);
    if (started || streamEnded || targeted || staged) bridge.syncLiveTurnPresentation();
  }
  bridge.store.setActiveTool(callEvent.toolName, callEvent.toolCallId ?? null);
}

export function handleToolCallEvent(bridge: AgentEventBridge, callEvent: ToolCallAgentEvent): void {
  handleGenericToolCall(bridge, callEvent);
}

/** Live progress of a running tool lands on its rail step only — never on the transcript. */
export function handleToolProgressEvent(
  bridge: AgentEventBridge,
  progressEvent: ToolProgressAgentEvent
): void {
  if (bridge.liveTurnTracker.progressTool(progressEvent.toolCallId, progressEvent.progress)) {
    bridge.syncLiveTurnPresentation();
  }
}
