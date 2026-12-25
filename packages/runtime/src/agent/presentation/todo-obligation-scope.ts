/**
 * Todo obligation scope — completion obligations are ask/submit-scoped, not
 * session-cumulative (Done-Arbitration companion to workplan epochs).
 *
 * The epoch is structural, never read from wording: while the active epoch
 * still has open todos, every submit continues it ("weiter", "続けて",
 * "continúa" alike) — the model, which owns the list, removes or cancels items
 * the new request makes obsolete (the open-work reminder says so, and that
 * reminder is one soft nudge, never a block). Once nothing is open, the next
 * submit opens a new epoch; finished items of older epochs stay in the session
 * for the GUI only. Same rule as Claude Code / Codex / OpenCode, whose lists
 * simply live until the model changes them.
 */

import { randomUUID } from "node:crypto";
import type { TodoItem } from "../../tools/todo.js";

export function newTodoObligationEpochId(): string {
  return `todo-epoch-${randomUUID().slice(0, 8)}`;
}

export function stampTodosWithEpoch(todos: TodoItem[], epochId: string): TodoItem[] {
  return todos.map((todo) =>
    todo.obligationEpochId === epochId ? todo : { ...todo, obligationEpochId: epochId }
  );
}

/** Untagged legacy todos inherit the first epoch so they keep gating until a new ask. */
export function stampUntaggedTodos(todos: TodoItem[], epochId: string): TodoItem[] {
  return todos.map((todo) =>
    todo.obligationEpochId ? todo : { ...todo, obligationEpochId: epochId }
  );
}

export interface EnsureTodoObligationEpochInput {
  activeEpochId: string | null;
  todos: TodoItem[];
  /** Resume after error / Continue — never open a new epoch mid-task. */
  keepEpoch?: boolean;
}

export interface EnsureTodoObligationEpochResult {
  activeEpochId: string;
  todos: TodoItem[];
  supersededPrior: boolean;
}

export function ensureTodoObligationEpoch(
  input: EnsureTodoObligationEpochInput
): EnsureTodoObligationEpochResult {
  if (!input.activeEpochId) {
    const activeEpochId = newTodoObligationEpochId();
    return {
      activeEpochId,
      todos: stampUntaggedTodos(input.todos, activeEpochId),
      supersededPrior: false
    };
  }

  if (input.keepEpoch === true || hasOpenTodos(input.todos, input.activeEpochId)) {
    return {
      activeEpochId: input.activeEpochId,
      todos: input.todos,
      supersededPrior: false
    };
  }

  return {
    activeEpochId: newTodoObligationEpochId(),
    todos: input.todos,
    supersededPrior: true
  };
}

function hasOpenTodos(todos: readonly TodoItem[], activeEpochId: string): boolean {
  return filterTodosForActiveEpoch(todos, activeEpochId).some(
    (todo) => todo.status === "pending" || todo.status === "in_progress"
  );
}

/**
 * Every item in an `update_todo_list` rewrite joins the active epoch — the model
 * chose to track it for the current ask.
 */
export function tagTodosForActiveEpoch(
  todos: TodoItem[],
  activeEpochId: string | null
): TodoItem[] {
  if (!activeEpochId) return todos;
  return stampTodosWithEpoch(todos, activeEpochId);
}

/** Todos that belong to the active obligation epoch (or untagged while no epoch is set). */
export function filterTodosForActiveEpoch(
  todos: readonly TodoItem[],
  activeEpochId: string | null
): TodoItem[] {
  if (!activeEpochId) return [...todos];
  return todos.filter(
    (todo) => !todo.obligationEpochId || todo.obligationEpochId === activeEpochId
  );
}

/** A todo as the wire ships it: the item plus whether it belongs to the current submit. */
export type WireTodo = TodoItem & { current: boolean };

/**
 * The wire list for every client: each item says whether it belongs to the
 * active obligation epoch (untagged items count, as in `filterTodosForActiveEpoch`).
 * A plan of an earlier submit stays in the list as history; a client never
 * presents its items as the step in play.
 */
export function projectTodosForWire(
  todos: readonly TodoItem[],
  activeEpochId: string | null
): WireTodo[] {
  return todos.map((todo) => ({
    ...todo,
    current: !activeEpochId || !todo.obligationEpochId || todo.obligationEpochId === activeEpochId
  }));
}
