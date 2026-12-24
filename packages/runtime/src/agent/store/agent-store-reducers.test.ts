import { describe, expect, it } from "vitest";
import { settleTodosAtRunEnd } from "./agent-store-reducers.js";
import type { TodoItem } from "../../tools/todo.js";

describe("settleTodosAtRunEnd", () => {
  it("returns the same array when nothing is in progress", () => {
    const todos: TodoItem[] = [
      { id: "a", content: "write the parser", status: "completed" },
      { id: "b", content: "document the flags", status: "pending" }
    ];
    expect(settleTodosAtRunEnd(todos)).toBe(todos);
    expect(settleTodosAtRunEnd([])).toEqual([]);
  });

  it("returns in-progress items to pending, never to completed", () => {
    const pending: TodoItem = { id: "b", content: "document the flags", status: "pending" };
    const cancelled: TodoItem = { id: "d", content: "port to Windows", status: "cancelled" };
    const todos: TodoItem[] = [
      { id: "a", content: "write the parser", status: "in_progress" },
      pending,
      {
        id: "c",
        content: "run the project checks",
        status: "in_progress",
        kind: "verify_project"
      },
      cancelled
    ];
    const next = settleTodosAtRunEnd(todos);
    expect(next.map((todo) => todo.status)).toEqual(["pending", "pending", "pending", "cancelled"]);
    expect(next[1]).toBe(pending);
    expect(next[3]).toBe(cancelled);
    expect(next[2]?.kind).toBe("verify_project");
  });
});
