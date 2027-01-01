/**
 * `turn_ended` and `turn_discarded` event handling for `AgentEventBridge` —
 * the two largest turn-boundary cases (assistant commit/finalize, and the
 * Cursor-style failed-tool-rail preservation on mid-stream retries).
 */
import { discardReason } from "../turn/run/discard-reason.js";
import type { DisplayPhrase } from "../../contracts/presentation-types.js";
import type { AgentEventBridge } from "./agent-event-bridge.js";
import { flushPendingStreamingContent } from "./event-bridge-streaming.js";
import type { TurnDiscardedAgentEvent, TurnEndedAgentEvent } from "../events.js";
import { stripXmlToolCallMarkup } from "../presentation/formatters/xml-tool-markup.js";
import {
  answerCitationBase,
  answerSourceList,
  resolveAttachmentCitations
} from "../presentation/formatters/attachment-citations.js";
import { harnessBlockRenderings } from "../presentation/harness-blocks.js";
import { linkCitationMarkers } from "../presentation/formatters/citation-marker-links.js";
import { resolveFileReferenceLinks } from "../presentation/formatters/file-reference-links.js";
import { planStepsOf } from "../presentation/plan-steps.js";
import { resolveSourceLabelMarkers } from "../presentation/formatters/source-label-citations.js";
import {
  buildAnswerPresentation,
  isHarnessChromeOnlyAssistantText,
  sanitizeUserVisibleAssistantText
} from "../presentation/index.js";
import { resolveGeneratingAfterAssistantCommit } from "../store/agent-store-reducers.js";
import { resolveTurnDiscardNotice } from "../turn-discard-policy.js";
import { toolClosesTurn } from "../../tools/tool-effects.js";

/** The turn's answer and thinking as the transcript shows them, with the sources the answer cites. */
function endedTurnContent(bridge: AgentEventBridge, endedEvent: TurnEndedAgentEvent) {
  const rawText = stripXmlToolCallMarkup(endedEvent.content || "");
  // Presentation airlock: drop harness chrome that must not appear as chat.
  const sanitizedText = isHarnessChromeOnlyAssistantText(rawText)
    ? ""
    : sanitizeUserVisibleAssistantText(rawText);
  const turnCitations = answerCitationBase(
    bridge.store.getState().messages.filter((message) => message.id !== bridge.openTurnAssistantId),
    sanitizedText
  );
  // Tool source labels `[S3]` → the turn-wide numbers clients render; then
  // `[A1 p. 3]` attachment markers → numbered sources after the tool sources.
  const cited = resolveAttachmentCitations(
    resolveSourceLabelMarkers(sanitizedText, turnCitations),
    bridge.attachmentCitationSources,
    turnCitations
  );
  // File references (`src/app.ts:42`) → `file://…#L42` links the clients open.
  const authoredText = resolveFileReferenceLinks(cited.text, {
    workspaceRoot: bridge.workspaceRoot ?? "",
    grants: bridge.fileLinkGrants(),
    knownFiles: () =>
      bridge.store
        .getState()
        .messages.flatMap(
          ({ presentation }) =>
            presentation?.targetPaths ?? (presentation?.targetPath ? [presentation.targetPath] : [])
        )
  });
  // Display only: every `[n]` becomes a link to its source. The authored text stays beside it.
  const finalText = linkCitationMarkers(
    authoredText,
    answerSourceList(turnCitations, cited.citations),
    harnessBlockRenderings(endedEvent.harnessBlocks)
  );
  // Same airlock for thinking — capable models dump AGENT MODE into
  // the reasoning channel the same way they dump it into answers.
  const sanitizedReasoning = endedEvent.reasoningContent
    ? sanitizeUserVisibleAssistantText(endedEvent.reasoningContent)
    : undefined;
  const finalReasoning = sanitizedReasoning?.trim() ? sanitizedReasoning : undefined;
  return { turnCitations, cited, finalText, authoredText, finalReasoning };
}

/**
 * What the commit carries beside the text. A commit that ends the run drains the
 * live rail; one before more tools keeps it.
 */
function endedCommitPresentation(
  bridge: AgentEventBridge,
  endedEvent: TurnEndedAgentEvent,
  content: ReturnType<typeof endedTurnContent>,
  shape: { hasUpcomingTools: boolean; workFollows: boolean }
) {
  const { turnCitations, cited, finalText, authoredText, finalReasoning } = content;
  const { hasUpcomingTools, workFollows } = shape;
  // Mirror store commit policy: only drain live chrome when this commit ends
  // the run. Mid-tool / reasoning-only micro-turns keep the live rail.
  const endsRun = !resolveGeneratingAfterAssistantCommit({
    hasToolCalls: hasUpcomingTools,
    hasVisibleText: Boolean(finalText.trim()),
    ...(finalReasoning !== undefined ? { reasoning: finalReasoning } : {}),
    prevGenerationPhase: bridge.store.getState().generationPhase,
    prevGenerationNotice: bridge.store.getState().generationNotice
  }).generating;
  const completeReasoning =
    finalReasoning ?? bridge.store.getState().streamingReasoning ?? undefined;
  const finishedTurnPresentation = endsRun
    ? bridge.consumeFinishedTurnPresentation(completeReasoning)
    : null;
  if (!endsRun && (finalText.trim() || hasUpcomingTools)) {
    bridge.liveTurnTracker.completeThinking(completeReasoning);
    bridge.syncLiveTurnPresentation();
  }
  // Narration before more tools hands the turn's sources on to the answer.
  const answerSources =
    finalText.trim() && !workFollows
      ? answerSourceList(turnCitations, cited.citations)
      : cited.citations;
  const answerPresentation = finalText.trim()
    ? buildAnswerPresentation({ text: finalText, phase: "completed" })
    : undefined;
  // Plan mode ends with a concrete plan: mark the turn so the approval
  // card renders on it and `resolvePlanApproval` has one owner to answer.
  // A harness stop (guard_rejections, max_turns, …) or the user's Stop ends the run without one.
  const markPlanApproval =
    endsRun &&
    Boolean(finalText.trim()) &&
    !endedEvent.stopCode &&
    bridge.store.getState().generationPhase !== "stopped" &&
    bridge.store.getState().approvalMode === "plan";
  const planSteps = markPlanApproval ? planStepsOf(bridge.store.getState()) : undefined;
  return {
    ...(endsRun ? { finishedTurnPresentation } : {}),
    ...(markPlanApproval ? { planApproval: true as const } : {}),
    ...(planSteps ? { planSteps } : {}),
    ...(answerPresentation ? { presentation: answerPresentation } : {}),
    ...(answerSources.length > 0 ? { citations: answerSources } : {}),
    ...(authoredText !== finalText ? { modelText: authoredText } : {}),
    ...(endedEvent.stopCode ? { stopCode: endedEvent.stopCode } : {}),
    ...(endedEvent.harnessBlocks ? { harnessBlocks: endedEvent.harnessBlocks } : {})
  };
}

/** A turn that said, thought or called something: commit its assistant row, or drop an empty one. */
function commitEndedTurn(
  bridge: AgentEventBridge,
  endedEvent: TurnEndedAgentEvent,
  shape: { hasUpcomingTools: boolean; workFollows: boolean }
): void {
  const { hasUpcomingTools, workFollows } = shape;
  const content = endedTurnContent(bridge, endedEvent);
  const { finalText, finalReasoning } = content;
  const hasVisibleContent =
    Boolean(finalText.trim()) || Boolean(finalReasoning?.trim()) || hasUpcomingTools;
  if (!hasVisibleContent) {
    if (bridge.openTurnAssistantId) {
      bridge.store.discardAssistantMessage(bridge.openTurnAssistantId);
      bridge.openTurnAssistantId = null;
    }
    bridge.store.setStreamingText(null);
    bridge.store.setStreamingReasoning(null);
    bridge.lastTurnEndedCommittedAssistant = false;
    return;
  }
  const commitPresentation = endedCommitPresentation(bridge, endedEvent, content, shape);
  const openId = bridge.openTurnAssistantId;
  if (openId) {
    bridge.store.finalizeAssistantMessage(
      openId,
      finalText,
      "main",
      finalReasoning,
      endedEvent.toolCalls,
      commitPresentation
    );
  }
  const committedId =
    openId ??
    bridge.store.applyAssistantMessage(
      finalText,
      "main",
      finalReasoning,
      endedEvent.toolCalls,
      commitPresentation
    );
  // Mid-tool narration: put a muted one-liner on the turn rail so
  // users see *why* the next tools are being called (Cursor-style).
  if (finalText.trim() && workFollows) {
    bridge.liveTurnTracker.appendAnswerStatus(finalText, committedId);
    bridge.syncLiveTurnPresentation();
  }
  bridge.openTurnAssistantId = null;
  bridge.lastTurnEndedCommittedAssistant = true;
}

export function handleTurnEndedEvent(
  bridge: AgentEventBridge,
  endedEvent: TurnEndedAgentEvent
): void {
  bridge.clearStreamingTimer();
  flushPendingStreamingContent(bridge);
  bridge.clearStreamingReasoningBuffers();
  const hasUpcomingTools = Boolean(endedEvent.toolCalls && endedEvent.toolCalls.length > 0);
  // Text beside presentation-only calls (follow-up chips) is the answer, not
  // narration before more work: no model call follows them.
  const workFollows = (endedEvent.toolCalls ?? []).some(
    (call) => !toolClosesTurn(call.function.name)
  );
  if (endedEvent.content || endedEvent.reasoningContent || hasUpcomingTools) {
    commitEndedTurn(bridge, endedEvent, { hasUpcomingTools, workFollows });
  } else {
    bridge.openTurnAssistantId = null;
    bridge.store.setStreamingText(null);
    bridge.store.setStreamingReasoning(null);
    bridge.lastTurnEndedCommittedAssistant = false;
  }
  if (hasUpcomingTools) {
    const firstTool = endedEvent.toolCalls?.[0];
    if (firstTool?.function?.name) {
      bridge.store.setActiveTool(firstTool.function.name, firstTool.id ?? null);
      bridge.liveTurnTracker.queueTools(firstTool.id);
      bridge.syncLiveTurnPresentation();
    }
  } else {
    bridge.store.setActiveTool(null);
  }
}

function handleSilentTurnDiscard(bridge: AgentEventBridge): void {
  // Silent discard: a turn the harness redirects or soft-continues that the
  // user should not see as a withdrawal. Drop it entirely — including any
  // streamed reasoning — so it leaves no transcript trace.
  bridge.liveTurnTracker.clear();
  bridge.designDraft?.clear();
  bridge.store.clearToolCallRecords();
  bridge.clearStreamingTimer();
  bridge.pendingStreamingContent = null;
  bridge.clearStreamingReasoningBuffers();
  if (bridge.lastTurnEndedCommittedAssistant) {
    bridge.store.discardLastAssistantMessage();
  } else if (bridge.openTurnAssistantId) {
    bridge.store.discardAssistantMessage(bridge.openTurnAssistantId);
  }
  bridge.openTurnAssistantId = null;
  bridge.store.setStreamingText(null);
  bridge.store.setStreamingReasoning(null);
  bridge.lastTurnEndedCommittedAssistant = false;
  bridge.store.setActiveTool(null);
  // The tools the turn already ran stay on the transcript: the rail shows them at once.
  bridge.store.setLiveTurnPresentation(bridge.liveTurnTracker.reseed());
}

/** The row text of a tool failed by a discard that gave no reason. */
const STOPPED_MID_STREAM = discardReason("discard.stopped_mid_stream");

export function failInFlightToolsOnLiveRail(
  bridge: AgentEventBridge,
  reason: string,
  copy?: DisplayPhrase
): string[] {
  const failedToolCallIds = bridge.liveTurnTracker.failInFlightTools(reason, copy);
  bridge.liveTurnTracker.completeThinking();
  for (const toolCallId of failedToolCallIds) {
    const step = bridge.liveTurnTracker
      .getPresentation()
      ?.steps.find((entry) => entry.toolCallId === toolCallId);
    if (!step?.toolName) continue;
    bridge.store.updateToolPresentationByCallId(toolCallId, {
      presentation: {
        kind: "tool",
        phase: "failed",
        title: step.title,
        summary: step.summary,
        icon: step.icon,
        ...(copy ? { phrases: { ...step.phrases, body: copy } } : {}),
        ...(step.subtitle ? { subtitle: step.subtitle } : {}),
        ...(step.argsPreview ? { argsPreview: step.argsPreview } : {})
      }
    });
  }
  bridge.syncLiveTurnPresentation();
  return failedToolCallIds;
}

export function handleTurnDiscardedEvent(
  bridge: AgentEventBridge,
  discardedEvent: TurnDiscardedAgentEvent
): void {
  bridge.streamedToolCallPreviews.clear();
  bridge.streamedToolCallSignatures.clear();
  if (discardedEvent.silent) {
    handleSilentTurnDiscard(bridge);
    return;
  }

  // Non-silent recovery discard (stream path/content abort, repetition,
  // …): keep the Cursor-style rail. Fail in-flight tools in place and
  // leave them on liveTurnPresentation so the next retry appends below
  // — never wipe the timeline to an empty state mid-loop.
  const failedToolCallIds = failInFlightToolsOnLiveRail(
    bridge,
    discardedEvent.reason?.trim() || STOPPED_MID_STREAM.text,
    discardedEvent.reason?.trim() ? discardedEvent.copy : STOPPED_MID_STREAM.copy
  );

  // Retracting a just-ended "final" answer must not clear the rail with it. The
  // turn is being RETRIED, so those completed tool steps are history the retry
  // appends to — not a draft to erase. Only the silent path (a draft the client
  // never saw) drops the rail; it returned above.
  const notice = resolveTurnDiscardNotice({
    reason: discardedEvent.reason,
    copy: discardedEvent.copy,
    code: discardedEvent.audit?.code,
    transport: discardedEvent.audit?.transport,
    hasFailedToolRow: failedToolCallIds.length > 0,
    recommitted: discardedEvent.recommitted,
    hadCommittedAnswer: bridge.lastTurnEndedCommittedAssistant
  });

  const hadVisibleStreamingTurn = bridge.hasVisibleStreamingTurn();
  bridge.preserveVisibleStreamingTurn();
  if (bridge.lastTurnEndedCommittedAssistant) {
    bridge.store.discardLastAssistantMessage();
  } else if (!hadVisibleStreamingTurn) {
    bridge.store.setStreamingText(null);
    bridge.store.setStreamingReasoning(null);
  }
  bridge.lastTurnEndedCommittedAssistant = false;
  bridge.store.setActiveTool(null);
  // Prefer the failed tool row as the visible signal; the policy
  // returns a null notice in that case.
  if (notice) {
    bridge.store.applyNotice("turn_discarded", notice);
  }
}
