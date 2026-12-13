/**
 * Session todo projection for the chat plan (composer dock). Authority: runtime
 * `agent/todo.ts` (`TodoItem`); light snapshots ship structured `todos` — this
 * client never infers status from content.
 */
import { isRecord } from "./is-record.js";

export const TODO_STATUSES = ["pending", "in_progress", "completed", "cancelled"] as const;

export type TodoStatus = (typeof TODO_STATUSES)[number];

export interface TodoItemView {
  id: string;
  content: string;
  status: TodoStatus;
  kind?: string;
}

function readTodo(value: unknown): TodoItemView | null {
  if (!isRecord(value)) return null;
  if (typeof value.id !== "string" || value.id.length === 0) return null;
  if (typeof value.content !== "string") return null;
  if (
    typeof value.status !== "string" ||
    !(TODO_STATUSES as readonly string[]).includes(value.status)
  ) {
    return null;
  }
  return {
    id: value.id,
    content: value.content,
    status: value.status as TodoStatus,
    ...(typeof value.kind === "string" ? { kind: value.kind } : {})
  };
}

/** Read the structured todo list, dropping malformed rows (never blanks the panel). */
export function readTodos(value: unknown): TodoItemView[] {
  if (!Array.isArray(value)) return [];
  const todos: TodoItemView[] = [];
  for (const item of value) {
    const parsed = readTodo(item);
    if (parsed) todos.push(parsed);
  }
  return todos;
}

function isOpenWork(todo: TodoItemView): boolean {
  return todo.status === "pending" || todo.status === "in_progress";
}

/**
 * Swift `effectiveTodoStatus`: while a run is still generating and the model
 * already settled every step, the last non-cancelled step reads as in
 * progress — the plan is not done until the run is.
 */
export function effectiveTodoStatus(
  todo: TodoItemView,
  todos: ReadonlyArray<TodoItemView>,
  isGenerating: boolean
): TodoStatus {
  if (!isGenerating || todos.length === 0 || todos.some(isOpenWork)) return todo.status;
  if (todo.id === todos.at(-1)?.id && todo.status !== "cancelled") return "in_progress";
  return todo.status;
}

/** Swift `effectiveTodoCompletedCount` (same rule as `effectiveTodoStatus`). */
export function effectiveTodoCompletedCount(
  todos: ReadonlyArray<TodoItemView>,
  isGenerating: boolean
): number {
  const completed = todos.filter((todo) => todo.status === "completed").length;
  if (!isGenerating || todos.length === 0 || todos.some(isOpenWork)) return completed;
  return Math.max(0, completed - (todos.at(-1)?.status === "cancelled" ? 0 : 1));
}

/**
 * Legacy: the runtime strips list markup when it stores a todo, so only rows
 * stored before that carry "- [x] 1. " prefixes. Structure only — a todo's
 * words (status words included) are never removed.
 */
export function cleanTodoContent(raw: string): string {
  return raw.replace(/^(?:[-*]\s+)?(?:\[[ xX-]\]\s+)?(?:\d+[.)]\s+)?/, "").trim();
}
