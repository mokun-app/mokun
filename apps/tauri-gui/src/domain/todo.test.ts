import { describe, expect, it } from "vitest";
import {
  cleanTodoContent,
  effectiveTodoCompletedCount,
  effectiveTodoStatus,
  readTodos,
  type TodoItemView
} from "./todo.js";

describe("readTodos", () => {
  it("reads structured todos and drops malformed rows", () => {
    const todos = readTodos([
      { id: "t1", content: "Do the thing", status: "in_progress", kind: "work" },
      { id: "", content: "missing id", status: "pending" },
      { id: "t2", content: "Unknown status", status: "eventually" },
      { id: "t3", content: "Done", status: "completed" },
      "nope"
    ]);
    expect(todos).toEqual([
      { id: "t1", content: "Do the thing", status: "in_progress", kind: "work" },
      { id: "t3", content: "Done", status: "completed" }
    ]);
  });

  it("returns an empty list for missing or non-array payloads", () => {
    expect(readTodos(undefined)).toEqual([]);
    expect(readTodos(null)).toEqual([]);
    expect(readTodos({})).toEqual([]);
  });
});

describe("effective todo status", () => {
  const settled: TodoItemView[] = [
    { id: "a", content: "One", status: "completed" },
    { id: "b", content: "Two", status: "completed" }
  ];

  it("keeps the last step in progress while a settled plan is still generating", () => {
    expect(effectiveTodoStatus(settled[1]!, settled, true)).toBe("in_progress");
    expect(effectiveTodoStatus(settled[0]!, settled, true)).toBe("completed");
    expect(effectiveTodoStatus(settled[1]!, settled, false)).toBe("completed");
    expect(effectiveTodoCompletedCount(settled, true)).toBe(1);
    expect(effectiveTodoCompletedCount(settled, false)).toBe(2);
  });

  it("reports raw status while work is still open", () => {
    const open: TodoItemView[] = [...settled, { id: "c", content: "Three", status: "pending" }];
    expect(effectiveTodoStatus(open[1]!, open, true)).toBe("completed");
    expect(effectiveTodoCompletedCount(open, true)).toBe(2);
  });

  it("strips markdown-era prefixes from todo content", () => {
    expect(cleanTodoContent("- [x] 2. Ship it ")).toBe("Ship it");
    expect(cleanTodoContent("Pending approval flow")).toBe("Pending approval flow");
    expect(cleanTodoContent("done: Review")).toBe("done: Review");
    expect(cleanTodoContent("Plain step")).toBe("Plain step");
  });
});
