/**
 * Todo tail reminder appended to provider requests (outside stored history).
 * Only the active obligation epoch is shown — prior-ask leftovers stay out of
 * the mandate (`todo-obligation-scope.ts`).
 */

import { formatTodoListForPrompt, type TodoItem } from "../todo.js";
import { filterTodosForActiveEpoch } from "../todo-obligation-scope.js";
import type { ToolRegistry } from "../tool-registry.js";

export interface TodoTailHost {
  getTodos?: () => Array<{
    status: string;
    content: string;
    id?: string;
    kind?: TodoItem["kind"];
    obligationEpochId?: string;
  }>;
  getActiveTodoObligationEpochId?: () => string | null;
  registry: ToolRegistry;
}

export function countPendingTodos(host: TodoTailHost): number {
  if (!host.getTodos) return 0;
  if (!host.registry.get("update_todo_list")) return 0;
  const activeEpochId = host.getActiveTodoObligationEpochId?.() ?? null;
  const scoped = filterTodosForActiveEpoch(
    host.getTodos().map((t, i) => ({
      id: t.id ?? `todo-${i}`,
      content: t.content,
      status:
        t.status === "completed" || t.status === "in_progress" || t.status === "cancelled"
          ? t.status
          : ("pending" as TodoItem["status"]),
      ...(t.kind ? { kind: t.kind } : {}),
      ...(t.obligationEpochId ? { obligationEpochId: t.obligationEpochId } : {})
    })),
    activeEpochId
  );
  return scoped.filter((todo) => todo.status === "pending" || todo.status === "in_progress").length;
}

export function buildTodoTailReminder(
  getTodos:
    | (() => Array<{
        status: string;
        content: string;
        id?: string;
        kind?: TodoItem["kind"];
        obligationEpochId?: string;
      }>)
    | undefined,
  registry: ToolRegistry,
  options: {
    suppress?: boolean;
    getActiveTodoObligationEpochId?: () => string | null;
  } = {}
): string | undefined {
  if (options.suppress) return undefined;
  if (!getTodos) return undefined;
  if (!registry.get("update_todo_list")) return undefined;
  const activeEpochId = options.getActiveTodoObligationEpochId?.() ?? null;
  const scoped = filterTodosForActiveEpoch(
    getTodos().map((t, i) => ({
      id: t.id ?? `todo-${i}`,
      content: t.content,
      status:
        t.status === "completed" || t.status === "in_progress" || t.status === "cancelled"
          ? t.status
          : ("pending" as TodoItem["status"]),
      ...(t.kind ? { kind: t.kind } : {}),
      ...(t.obligationEpochId ? { obligationEpochId: t.obligationEpochId } : {})
    })),
    activeEpochId
  );
  const reminder = formatTodoListForPrompt(scoped);
  return reminder ? `[TASK TRACKER]\n${reminder}` : undefined;
}
