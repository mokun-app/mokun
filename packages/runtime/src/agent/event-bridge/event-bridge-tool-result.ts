/**
 * `tool_result` event handling for `AgentEventBridge`. Split out because this
 * single switch case (todo-list update, tool result presentation) was
 * the largest block in the bridge's event loop. Sub-agent lifecycle notices
 * come from `child_added` / `child_finished` (`event-bridge-child-added.ts`).
 */
import type { AgentEventBridge } from "./agent-event-bridge.js";
import { extractWebCitations, withDeclaredSources } from "../presentation/formatters/citations.js";
import type { ToolResultAgentEvent } from "../events.js";
import { normalizeTodoListInput } from "../../tools/todo-list-input.js";
import { parseNormalizedToolArguments } from "../dialect/tool-arg-normalize.js";
import { tagTodosForActiveEpoch } from "../presentation/todo-obligation-scope.js";
import { truncate } from "../../utils/text-utils.js";
import {
  buildToolPresentation,
  carriesLineCounts,
  resolveWriteDiffStats
} from "../presentation/index.js";
import { resolveFileChanges } from "../presentation/file-changes.js";
import { browserStepFacts } from "../presentation/browser-step-card.js";
import { formatToolResultBody } from "../presentation/formatters/tool-results.js";
import { phrase, renderBasePhrase } from "../../display-catalog/render-phrase.js";
import type { DisplayPhrase } from "../../contracts/presentation-types.js";
import type { StepDetail } from "../../contracts/step-detail-types.js";
import { deriveStepDetail } from "../presentation/display-detail.js";
import { extractUiDiff } from "../../tools/workspace-write/diff-preview.js";
import { extractArtifactQualityWidget, extractInlineWidget } from "./event-bridge-tool-widgets.js";
import {
  declaresCancelledResult,
  isPresentedToolResultError
} from "../../tools/tool-result/tool-result-outcome.js";

/** The call's parsed arguments; the lifecycle record answers when the bridge's map no longer holds them. */
function resolveCallArgs(
  bridge: AgentEventBridge,
  toolCallId: string
): Record<string, unknown> | undefined {
  const held = bridge.toolCallArgs.get(toolCallId);
  if (held) return held;
  const record = bridge.store.getState().toolCallRecords.find((entry) => entry.id === toolCallId);
  return record?.arguments ? parseNormalizedToolArguments(record.arguments) : undefined;
}

/** A result body as stored text and, where it holds Mokun prose, the catalog phrase behind it. */
interface ResultBody {
  text: string;
  phrase?: DisplayPhrase;
}

/**
 * Apply a todo-list result to the store's todo state and return the transcript
 * summary. Only the store side effect differs from other tools — the tool's
 * lifecycle (rail step, call record, active tool) settles through the one
 * generic path, or the step stays "running" and pulls every later mid-turn
 * answer above itself on the rail.
 */
function applyTodoListResult(
  bridge: AgentEventBridge,
  resultEvent: ToolResultAgentEvent
): ResultBody {
  let todosRaw: unknown;
  let mergeFlag: unknown;
  const storedArgs = resultEvent.toolCallId
    ? bridge.toolCallArgs.get(resultEvent.toolCallId)
    : undefined;
  try {
    const result = JSON.parse(resultEvent.output) as Record<string, unknown>;
    todosRaw = result.todos;
    mergeFlag = result.merge;
  } catch {
    todosRaw = storedArgs?.todos;
    mergeFlag = storedArgs?.merge;
  }
  if (mergeFlag === undefined) {
    mergeFlag = storedArgs?.merge;
  }
  const previousTodos = bridge.store.getState().todos;
  const todosInput = todosRaw === "" ? [] : todosRaw;
  const todos = tagTodosForActiveEpoch(
    normalizeTodoListInput(todosInput, previousTodos, { merge: mergeFlag }),
    bridge.store.getState().activeTodoObligationEpochId
  );
  if (todos.length === 0 && bridge.store.getState().todos.length > 0) {
    const ignored = phrase("result.todo_update_ignored");
    return { text: renderBasePhrase(ignored), phrase: ignored };
  }
  // The model's own bookkeeping is applied as sent. Refusing to mark verify
  // todos done without matching evidence left them open forever when a check
  // was env-broken, and the open-work gate then held finished runs on them
  bridge.store.applyTodoUpdate(todos);
  const done = todos.filter((t) => t.status === "completed").length;
  const summary = phrase("result.todos_updated", { done, total: todos.length });
  return { text: `Updated todo list (${done}/${todos.length} done)`, phrase: summary };
}

/** The airlock's summary (or the todo update's, or the formatter's) with the phrase behind it. */
function resolveResultBody(
  resultEvent: ToolResultAgentEvent,
  args: Record<string, unknown> | undefined,
  override: ResultBody | undefined
): ResultBody {
  if (override) return override;
  const summary = resultEvent.displaySummary?.trim();
  if (summary) {
    return {
      text: summary,
      ...(resultEvent.displayPhrase ? { phrase: resultEvent.displayPhrase } : {})
    };
  }
  return formatToolResultBody({
    toolName: resultEvent.toolName,
    rawOutput: resultEvent.output,
    args
  });
}

/**
 * The expanded-row body: the airlock's (a handler's own or the plane default)
 * when it agrees with the settled outcome, else derived here — results that
 * never passed the airlock (a missing tool, a throw) still get theirs.
 */
function resolveDetail(
  resultEvent: ToolResultAgentEvent,
  args: Record<string, unknown> | undefined,
  failed: boolean
): StepDetail | undefined {
  const given = resultEvent.detail;
  if (
    given &&
    (resultEvent.toolName === "workspace_browser_verify" || failed === !!given.failure)
  ) {
    return given;
  }
  return deriveStepDetail({
    toolName: resultEvent.toolName,
    output: extractUiDiff(resultEvent.output).clean,
    args,
    failed
  });
}

/** What a finished call's output says: sources, widget, how it ended and what it changed. */
function settledResultFacts(
  resultEvent: ToolResultAgentEvent,
  args: Record<string, unknown> | undefined,
  resultSummary: string
) {
  // Web sources parsed from the output + the sources the tool declared
  // through the dual channel (a file URL + unit anchor, a loaded page's icon).
  const citations = withDeclaredSources(
    extractWebCitations(resultEvent.toolName, resultEvent.output, args),
    resultEvent.sources ?? []
  );
  const inlineWidget =
    resultEvent.toolName === "create_inline_widget"
      ? extractInlineWidget(resultEvent.output)
      : extractArtifactQualityWidget(resultEvent.output, resultEvent.toolName, args);
  const cancelled = declaresCancelledResult(resultEvent.output);
  const failed =
    !cancelled &&
    (isPresentedToolResultError(resultEvent.output, resultEvent.outcome) ||
      isPresentedToolResultError(resultSummary, resultEvent.outcome));
  const phase: "cancelled" | "failed" | "completed" = cancelled
    ? "cancelled"
    : failed
      ? "failed"
      : "completed";
  const visionAttach =
    !failed &&
    resultEvent.toolName === "workspace_read" &&
    resultEvent.output.includes("[Image attached for vision:");
  const fileChanges =
    failed || !carriesLineCounts(resultEvent.toolName)
      ? undefined
      : resolveFileChanges({
          output: resultEvent.output,
          ...(resultEvent.uiDiff ? { uiDiff: resultEvent.uiDiff } : {})
        });
  const diffStats = failed
    ? null
    : fileChanges
      ? {
          additions: fileChanges.reduce((sum, file) => sum + file.additions, 0),
          deletions: fileChanges.reduce((sum, file) => sum + file.deletions, 0)
        }
      : resolveWriteDiffStats({
          toolName: resultEvent.toolName,
          output: resultEvent.uiDiff
            ? JSON.stringify({ diff: resultEvent.uiDiff })
            : resultEvent.output,
          ...(args ? { args } : {})
        });
  return {
    citations,
    inlineWidget,
    cancelled,
    failed,
    phase,
    visionAttach,
    fileChanges,
    diffStats
  };
}

/** The settled step as the clients render it. */
function settledPresentation(
  bridge: AgentEventBridge,
  resultEvent: ToolResultAgentEvent,
  args: Record<string, unknown> | undefined,
  facts: ReturnType<typeof settledResultFacts>
) {
  const { cancelled, failed, phase, visionAttach, fileChanges, diffStats } = facts;
  const presentation = buildToolPresentation({
    toolName: resultEvent.toolName,
    phase,
    isError: failed,
    completedAt: Date.now(),
    ...(args ? { args } : {}),
    ...(diffStats?.additions ? { additions: diffStats.additions } : {}),
    ...(diffStats?.deletions ? { deletions: diffStats.deletions } : {}),
    ...(fileChanges ? { fileChanges } : {}),
    ...(resultEvent.uiDiff ? { diff: resultEvent.uiDiff } : {}),
    ...(visionAttach ? { resultKind: "vision_attach" as const } : {}),
    rawOutput: resultEvent.output,
    intermediateFiles: bridge.intermediateFiles(),
    ...(resultEvent.displayActions?.length ? { actions: resultEvent.displayActions } : {})
  });
  // MCP App view: the binding rides the step, the preserved result only the
  // stored tool message (the light wire drops it; `getMcpAppView` reads it).
  const mcpAppBinding =
    resultEvent.mcpApp && !failed
      ? {
          serverId: resultEvent.mcpApp.serverId,
          toolName: resultEvent.mcpApp.toolName,
          resourceUri: resultEvent.mcpApp.resourceUri
        }
      : undefined;
  if (mcpAppBinding && resultEvent.mcpApp) {
    presentation.mcpApp = { ...mcpAppBinding, result: resultEvent.mcpApp.result };
  }
  if (resultEvent.displayActionPhrases?.length) {
    presentation.phrases = { ...presentation.phrases, actions: resultEvent.displayActionPhrases };
  }
  // A cancelled call has no body to open: its result text is guidance for the model.
  const detail = cancelled ? undefined : resolveDetail(resultEvent, args, failed);
  if (detail) presentation.detail = detail;
  const subAgentId = bridge.subAgentIdFor(resultEvent.toolName, resultEvent.toolCallId, args);
  if (subAgentId) presentation.subAgentId = subAgentId;
  return { presentation, mcpAppBinding, detail, subAgentId };
}

/** Closes the call's record and its step on the live rail. */
function finishToolCallStep(
  bridge: AgentEventBridge,
  resultEvent: ToolResultAgentEvent,
  toolCallId: string,
  step: {
    args: Record<string, unknown> | undefined;
    resultSummary: string;
    failed: boolean;
    phase: ReturnType<typeof settledResultFacts>["phase"];
    diffStats: ReturnType<typeof settledResultFacts>["diffStats"];
  } & ReturnType<typeof settledPresentation>
): void {
  const { args, resultSummary, failed, phase, diffStats } = step;
  const { presentation, mcpAppBinding, detail, subAgentId } = step;
  bridge.recordToolCallFinished(
    toolCallId,
    resultEvent.output,
    failed ? truncate(resultSummary, 500, "") : undefined
  );
  bridge.liveTurnTracker.completeTool(toolCallId, phase, diffStats ?? undefined, {
    title: presentation.title,
    summary: presentation.summary,
    ...(presentation.phrases ? { phrases: presentation.phrases } : {}),
    icon: presentation.icon,
    ...(presentation.subtitle ? { subtitle: presentation.subtitle } : {}),
    ...(presentation.command ? { command: presentation.command } : {}),
    ...(presentation.program ? { program: presentation.program } : {}),
    ...(presentation.outcome ? { outcome: presentation.outcome } : {}),
    ...(presentation.diff ? { diff: presentation.diff } : {}),
    ...(presentation.fileChanges ? { fileChanges: presentation.fileChanges } : {}),
    ...(presentation.actions?.length ? { actions: presentation.actions } : {}),
    ...(mcpAppBinding ? { mcpApp: mcpAppBinding } : {})
  });
  if (subAgentId) bridge.liveTurnTracker.setStepFields(toolCallId, { subAgentId });
  const browser =
    resultEvent.toolName === "browser" && !resultEvent.simulated
      ? browserStepFacts({ args, output: resultEvent.output, images: detail?.images })
      : undefined;
  if (browser) bridge.liveTurnTracker.setStepFields(toolCallId, { browser });
  bridge.syncLiveTurnPresentation();
}

/**
 * A previewed call settles as a done step that claims nothing: its result text
 * is for the model, so it gives the row no body, sources, files or detail.
 */
function settlePreview(
  bridge: AgentEventBridge,
  resultEvent: ToolResultAgentEvent,
  args: Record<string, unknown> | undefined
): void {
  const { toolName, toolCallId, output, outcome } = resultEvent;
  const presentation = buildToolPresentation({
    toolName,
    ...(args ? { args } : {}),
    phase: "completed",
    completedAt: Date.now(),
    previewed: true
  });
  bridge.store.applyToolMessage(
    "",
    toolName,
    toolCallId,
    undefined,
    undefined,
    outcome,
    presentation,
    output
  );
  if (toolCallId) {
    finishToolCallStep(bridge, resultEvent, toolCallId, {
      args,
      resultSummary: "",
      failed: false,
      phase: "completed",
      diffStats: null,
      presentation,
      mcpAppBinding: undefined,
      detail: undefined,
      subAgentId: undefined
    });
  }
  bridge.store.recordHarnessToolOutcome(outcome);
  bridge.store.setActiveTool(null);
}

function settleToolResult(
  bridge: AgentEventBridge,
  resultEvent: ToolResultAgentEvent,
  summaryOverride?: ResultBody
): void {
  const args = resultEvent.toolCallId ? resolveCallArgs(bridge, resultEvent.toolCallId) : undefined;
  if (resultEvent.toolCallId) bridge.toolCallArgs.delete(resultEvent.toolCallId);
  if (resultEvent.simulated) return settlePreview(bridge, resultEvent, args);
  const body = resolveResultBody(resultEvent, args, summaryOverride);
  const resultSummary = body.text;
  const facts = settledResultFacts(resultEvent, args, resultSummary);
  const { citations, inlineWidget, failed, phase, diffStats } = facts;
  const { presentation, mcpAppBinding, detail, subAgentId } = settledPresentation(
    bridge,
    resultEvent,
    args,
    facts
  );
  bridge.store.applyToolMessage(
    resultSummary,
    resultEvent.toolName,
    resultEvent.toolCallId,
    citations.length > 0 ? citations : undefined,
    inlineWidget,
    resultEvent.outcome,
    body.phrase
      ? { ...presentation, phrases: { ...presentation.phrases, body: body.phrase } }
      : presentation,
    // Persist model-facing body when dual-channel shortens the GUI summary.
    resultEvent.output !== resultSummary ? resultEvent.output : undefined
  );
  if (resultEvent.toolCallId) {
    finishToolCallStep(bridge, resultEvent, resultEvent.toolCallId, {
      args,
      resultSummary,
      failed,
      phase,
      diffStats,
      presentation,
      mcpAppBinding,
      detail,
      subAgentId
    });
  }
  bridge.store.recordHarnessToolOutcome(resultEvent.outcome);
  bridge.store.setActiveTool(null);
}

/** Handles the full `tool_result` event: todo-list state, then the shared lifecycle. */
export function handleToolResultEvent(
  bridge: AgentEventBridge,
  resultEvent: ToolResultAgentEvent
): void {
  if (resultEvent.toolCallId && bridge.isToolCallCancelled(resultEvent.toolCallId)) return;
  const todoSummary =
    resultEvent.toolName === "update_todo_list"
      ? applyTodoListResult(bridge, resultEvent)
      : undefined;
  settleToolResult(bridge, resultEvent, todoSummary);
}
