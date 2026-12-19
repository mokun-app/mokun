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
  /**
   * Runtime fact (`projectTodosForWire`): the item belongs to the current
   * submit. `false` marks a plan of an earlier turn — history, never the step in
   * play. Absent (older runtime) reads as current.
   */
  current?: boolean;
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
    ...(typeof value.kind === "string" ? { kind: value.kind } : {}),
    ...(typeof value.current === "boolean" ? { current: value.current } : {})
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

/**
 * A todo's status as shown (Swift `effectiveTodoStatus`): the runtime's status,
 * except that an item of an earlier submit left in progress reads as pending —
 * it is not the step in play.
 */
export function effectiveTodoStatus(todo: TodoItemView): TodoStatus {
  return todo.status === "in_progress" && todo.current === false ? "pending" : todo.status;
}

/**
 * Legacy: the runtime strips list markup when it stores a todo, so only rows
 * stored before that carry "- [x] 1. " prefixes. Structure only — a todo's
 * words (status words included) are never removed.
 */
export function cleanTodoContent(raw: string): string {
  return raw.replace(/^(?:[-*]\s+)?(?:\[[ xX-]\]\s+)?(?:\d+[.)]\s+)?/, "").trim();
}
