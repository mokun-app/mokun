import { describe, expect, it } from "vitest";
import { listOpenTodos } from "./todo-completion-gate.js";
import type { TodoItem } from "../tools/todo.js";

describe("todo-completion-gate", () => {
  it("lists open work and open verify items separately; missing kind is work", () => {
    const todos: TodoItem[] = [
      { id: "1", content: "Ship feature", status: "in_progress" },
      { id: "2", content: "Run tests", status: "pending", kind: "verify_project" },
      { id: "3", content: "Done item", status: "completed" }
    ];
    expect(listOpenTodos(todos, "work").map((t) => t.content)).toEqual(["Ship feature"]);
    expect(listOpenTodos(todos, "verify").map((t) => t.content)).toEqual(["Run tests"]);
  });
});
