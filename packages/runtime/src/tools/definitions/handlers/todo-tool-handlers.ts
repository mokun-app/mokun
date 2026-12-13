import { normalizeTodoListInput } from "../../todo-list-input.js";

/** Execute the canonical todo-list wire contract used by update_todo_list. */
export function handleTodoToolCall(name: string, args: Record<string, unknown>): string | null {
  if (name !== "update_todo_list") return null;
  // Validate wire shape here; event-bridge merges against the live store list.
  normalizeTodoListInput(args.todos, [], { strict: true });
  return JSON.stringify({
    success: true,
    todos: args.todos,
    ...(args.merge !== undefined ? { merge: args.merge } : {})
  });
}
