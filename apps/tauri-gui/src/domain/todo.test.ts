import { describe, expect, it } from "vitest";
import { cleanTodoContent, effectiveTodoStatus, readTodos, type TodoItemView } from "./todo.js";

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
  it("shows the runtime status as sent, however the run goes", () => {
    const settled: TodoItemView[] = [
      { id: "a", content: "One", status: "completed" },
      { id: "b", content: "Two", status: "completed" }
    ];
    expect(settled.map(effectiveTodoStatus)).toEqual(["completed", "completed"]);
  });

  it("never shows an earlier submit's in-progress step as the step in play", () => {
    const earlier: TodoItemView = {
      id: "c",
      content: "Three",
      status: "in_progress",
      current: false
    };
    expect(effectiveTodoStatus(earlier)).toBe("pending");
    expect(effectiveTodoStatus({ ...earlier, current: true })).toBe("in_progress");
    expect(effectiveTodoStatus({ id: "d", content: "Four", status: "in_progress" })).toBe(
      "in_progress"
    );
  });

  it("reads the runtime's current flag and drops a malformed one", () => {
    expect(
      readTodos([
        { id: "a", content: "x", status: "completed", current: false },
        { id: "b", content: "y", status: "pending", current: "no" }
      ])
    ).toEqual([
      { id: "a", content: "x", status: "completed", current: false },
      { id: "b", content: "y", status: "pending" }
    ]);
  });

  it("strips markdown-era prefixes from todo content", () => {
    expect(cleanTodoContent("- [x] 2. Ship it ")).toBe("Ship it");
    expect(cleanTodoContent("Pending approval flow")).toBe("Pending approval flow");
    expect(cleanTodoContent("done: Review")).toBe("done: Review");
    expect(cleanTodoContent("Plain step")).toBe("Plain step");
  });
});
