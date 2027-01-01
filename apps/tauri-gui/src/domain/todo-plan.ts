/**
 * The chat's plan as the composer dock shows it: the counter, the per-step
 * statuses and the rule for when a finished plan leaves. Pure — the dock
 * section only renders it.
 */
import {
  cleanTodoContent,
  effectiveTodoStatus,
  type TodoItemView,
  type TodoStatus
} from "./todo.js";

export interface TodoPlanSummary {
  statuses: TodoStatus[];
  /** The steps to do, one per segment of the bar: a cancelled one counts only in a plan that was cancelled whole. */
  counted: TodoStatus[];
  completed: number;
  total: number;
  /** Every step settled. */
  finished: boolean;
  /** The step in progress, cleaned for one line; null when none is. */
  currentText: string | null;
  /** The id of that step. */
  currentId: string | null;
  /** The first pending step after the current one, cleaned for one line. */
  nextText: string | null;
}

export function summarizeTodoPlan(todos: ReadonlyArray<TodoItemView>): TodoPlanSummary {
  const statuses = todos.map(effectiveTodoStatus);
  const currentIndex = statuses.indexOf("in_progress");
  const current = todos[currentIndex];
  const next =
    currentIndex < 0
      ? undefined
      : todos.find((_, i) => i > currentIndex && statuses[i] === "pending");
  const kept = statuses.filter((status) => status !== "cancelled");
  const counted = kept.length > 0 ? kept : statuses;
  return {
    statuses,
    counted,
    completed: todos.filter((todo) => todo.status === "completed").length,
    total: counted.length,
    finished:
      todos.length > 0 &&
      todos.every((todo) => todo.status !== "pending" && todo.status !== "in_progress"),
    currentText: current ? cleanTodoContent(current.content) : null,
    currentId: current?.id ?? null,
    nextText: next ? cleanTodoContent(next.content) : null
  };
}

/**
 * The step the collapsed plan line names. The rail already shows the step in
 * progress as a group header, so the line names what follows it; with nothing
 * following (the last step) it names the step itself.
 */
export function planLineStep(
  plan: TodoPlanSummary,
  railPlanItemId: string | null
): { text: string | null; isNext: boolean } {
  const inRail = plan.currentId !== null && plan.currentId === railPlanItemId;
  if (inRail && plan.nextText !== null) return { text: plan.nextText, isNext: true };
  return { text: plan.currentText, isNext: false };
}

/** Identity of a plan: its steps and their statuses. */
export function todoPlanSignature(todos: ReadonlyArray<TodoItemView>): string {
  return todos.map((todo) => `${todo.id}:${todo.status}`).join("|");
}

/**
 * The signature to remember when the user sends a message: only a finished
 * plan is retired by it; a plan still at work stays.
 */
export function signatureToRetire(todos: ReadonlyArray<TodoItemView>): string | null {
  return summarizeTodoPlan(todos).finished ? todoPlanSignature(todos) : null;
}

/** The plan to show: none once the user moved on from this exact finished plan. */
export function visibleTodoPlan(
  todos: ReadonlyArray<TodoItemView>,
  retiredSignature: string | null
): ReadonlyArray<TodoItemView> {
  if (todos.length === 0) return todos;
  return retiredSignature !== null && todoPlanSignature(todos) === retiredSignature ? [] : todos;
}
