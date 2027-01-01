/** The transcript body of a tool result, and the todo state a todo-list result writes. */
import type { AgentEventBridge } from "./agent-event-bridge.js";
import type { ToolResultAgentEvent } from "../events.js";
import { normalizeTodoListInput } from "../../tools/todo-list-input.js";
import { tagTodosForActiveEpoch } from "../presentation/todo-obligation-scope.js";
import { formatToolResultBody } from "../presentation/formatters/tool-results.js";
import { phrase, renderBasePhrase } from "../../display-catalog/render-phrase.js";
import type { DisplayPhrase } from "../../contracts/presentation-types.js";

/** A result body as stored text and, where it holds Mokun prose, the catalog phrase behind it. */
export interface ResultBody {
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
export function applyTodoListResult(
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
  const dropped = todos.filter((t) => t.status === "cancelled").length;
  const total = dropped === todos.length ? dropped : todos.length - dropped;
  const summary = phrase("result.todos_updated", { done, total });
  return { text: `Updated todo list (${done}/${total} done)`, phrase: summary };
}

/** The airlock's summary (or the todo update's, or the formatter's) with the phrase behind it. */
export function resolveResultBody(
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
