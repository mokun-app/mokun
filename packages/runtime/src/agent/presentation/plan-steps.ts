/**
 * The steps of a plan awaiting approval are the open items the plan-mode run put
 * on the task list: the model declares them, the answer's text is never read for
 * them, and the step bar shows the same items once the plan is approved.
 */

import type { AgentState } from "../../contracts/agent-state.js";
import type { PlanStep } from "../../contracts/store-message.js";
import type { TodoItem } from "../../contracts/todo-types.js";
import { filterTodosForActiveEpoch } from "./todo-obligation-scope.js";

type PlanState = Pick<AgentState, "messages" | "todos" | "activeTodoObligationEpochId">;

function isOpen(todo: TodoItem): boolean {
  return todo.status === "pending" || todo.status === "in_progress";
}

/** Steps worth choosing among; undefined when this run declared none, or only one. */
export function planStepsOf(state: PlanState): PlanStep[] | undefined {
  const asked = state.messages.findLastIndex((message) => message.role === "user");
  const declared = state.messages
    .slice(asked + 1)
    .some((message) => message.toolName === "update_todo_list" && !message.isError);
  if (!declared) return undefined;
  const steps = filterTodosForActiveEpoch(state.todos, state.activeTodoObligationEpochId)
    .filter(isOpen)
    .map(({ id, content }) => ({ id, title: content }));
  return steps.length > 1 ? steps : undefined;
}

/** The task list without the steps the user left out. */
export function withoutPlanSteps(
  todos: readonly TodoItem[],
  leftOut: readonly PlanStep[]
): TodoItem[] {
  const ids = new Set(leftOut.map((step) => step.id));
  return todos.filter((todo) => !ids.has(todo.id));
}
