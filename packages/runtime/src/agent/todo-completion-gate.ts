import { effectiveKind, isVerifyKind, normalizeTodoStatus, type TodoItem } from "../tools/todo.js";
import { filterTodosForActiveEpoch } from "./presentation/todo-obligation-scope.js";

type LooseTodo = {
  status: string;
  content: string;
  id?: string;
  kind?: TodoItem["kind"];
  obligationEpochId?: string;
};

/**
 * Pending / in-progress todos of the active epoch that still block Done: `work`
 * items are open implementation work, `verify` items any verify kind.
 */
export function listOpenTodos(
  todos: LooseTodo[] | undefined,
  which: "work" | "verify",
  activeEpochId: string | null = null
): LooseTodo[] {
  if (!todos?.length) return [];
  const scoped = filterTodosForActiveEpoch(
    todos.map((todo, index) => ({
      id: todo.id ?? `open-${index}`,
      content: todo.content,
      status: normalizeTodoStatus(todo.status),
      ...(todo.kind ? { kind: todo.kind } : {}),
      ...(todo.obligationEpochId ? { obligationEpochId: todo.obligationEpochId } : {})
    })),
    activeEpochId
  );
  return scoped.filter((todo) => {
    if (todo.status !== "pending" && todo.status !== "in_progress") return false;
    const kind = effectiveKind(todo);
    return which === "work" ? kind === "work" : isVerifyKind(kind);
  });
}
