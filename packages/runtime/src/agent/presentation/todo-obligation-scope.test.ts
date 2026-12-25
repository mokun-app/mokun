import { describe, expect, it } from "vitest";
import {
  ensureTodoObligationEpoch,
  filterTodosForActiveEpoch,
  projectTodosForWire,
  tagTodosForActiveEpoch
} from "./todo-obligation-scope.js";
import { listOpenTodos } from "../todo-completion-gate.js";
import type { TodoItem } from "../../tools/todo.js";

describe("todo-obligation-scope", () => {
  it("opens a first epoch and stamps untagged legacy todos", () => {
    const todos: TodoItem[] = [
      { id: "todo-0", content: "Admin 404", status: "pending" },
      { id: "todo-1", content: "Turbopack panic", status: "in_progress" }
    ];
    const result = ensureTodoObligationEpoch({
      activeEpochId: null,
      todos
    });
    expect(result.activeEpochId).toMatch(/^todo-epoch-/);
    expect(result.todos.every((t) => t.obligationEpochId === result.activeEpochId)).toBe(true);
    expect(result.supersededPrior).toBe(false);
  });

  it("opens a new epoch once the active one has nothing open, without retagging old todos", () => {
    const epochA = "todo-epoch-aaaa";
    const todos: TodoItem[] = [
      { id: "todo-0", content: "Admin 404", status: "cancelled", obligationEpochId: epochA },
      {
        id: "todo-1",
        content: "Turbopack panic",
        status: "completed",
        obligationEpochId: epochA
      }
    ];
    const result = ensureTodoObligationEpoch({ activeEpochId: epochA, todos });
    expect(result.activeEpochId).not.toBe(epochA);
    expect(result.supersededPrior).toBe(true);
    expect(result.todos[0]!.obligationEpochId).toBe(epochA);
    expect(listOpenTodos(result.todos, "work", result.activeEpochId)).toEqual([]);
  });

  it("keeps an epoch with open work whatever the user writes — the model prunes the list", () => {
    // The earlier incident shape: a new ask while "Admin 404" was still open. The
    // leftover stays an obligation; the open-work reminder is one soft nudge
    // that tells the model to cancel items the new request made obsolete.
    const epochA = "todo-epoch-aaaa";
    const todos: TodoItem[] = [
      { id: "todo-0", content: "Admin 404", status: "pending", obligationEpochId: epochA }
    ];
    const result = ensureTodoObligationEpoch({ activeEpochId: epochA, todos });
    expect(result.activeEpochId).toBe(epochA);
    expect(result.supersededPrior).toBe(false);
    expect(listOpenTodos(result.todos, "work", result.activeEpochId).map((t) => t.content)).toEqual(
      ["Admin 404"]
    );
  });

  it("keeps the epoch on any follow-up while work is open, and on resume", () => {
    const epochA = "todo-epoch-aaaa";
    const todos: TodoItem[] = [
      { id: "todo-0", content: "Admin 404", status: "pending", obligationEpochId: epochA }
    ];
    const follow = ensureTodoObligationEpoch({
      activeEpochId: epochA,
      todos
    });
    expect(follow.activeEpochId).toBe(epochA);
    expect(follow.supersededPrior).toBe(false);

    const resume = ensureTodoObligationEpoch({
      activeEpochId: epochA,
      todos,
      keepEpoch: true
    });
    expect(resume.activeEpochId).toBe(epochA);
  });

  it("filters tracker/resume lists to the active epoch only", () => {
    const epochA = "todo-epoch-aaaa";
    const epochB = "todo-epoch-bbbb";
    const todos: TodoItem[] = [
      { id: "a", content: "Old leftover", status: "pending", obligationEpochId: epochA },
      { id: "b", content: "Current ask", status: "in_progress", obligationEpochId: epochB }
    ];
    expect(filterTodosForActiveEpoch(todos, epochB).map((t) => t.id)).toEqual(["b"]);
    expect(listOpenTodos(todos, "work", epochB).map((t) => t.content)).toEqual(["Current ask"]);
  });

  it("stamps update_todo_list rewrites onto the active epoch", () => {
    const tagged = tagTodosForActiveEpoch(
      [{ id: "todo-0", content: "New step", status: "pending" }],
      "todo-epoch-bbbb"
    );
    expect(tagged[0]!.obligationEpochId).toBe("todo-epoch-bbbb");
  });

  it("marks a finished plan of an earlier submit as not current once a new epoch opens", () => {
    const finished: TodoItem[] = [
      { id: "a", content: "Draft outline", status: "completed" },
      { id: "b", content: "Check sources", status: "completed" }
    ];
    const first = ensureTodoObligationEpoch({ activeEpochId: null, todos: finished });
    const stamped = projectTodosForWire(first.todos, first.activeEpochId);
    expect(stamped.every((t) => t.current)).toBe(true);

    const next = ensureTodoObligationEpoch({
      activeEpochId: first.activeEpochId,
      todos: first.todos
    });
    expect(next.activeEpochId).not.toBe(first.activeEpochId);
    const wire = projectTodosForWire(next.todos, next.activeEpochId);
    expect(wire.map((t) => t.current)).toEqual([false, false]);
    expect(wire.map((t) => t.status)).toEqual(["completed", "completed"]);
  });

  it("treats untagged todos and a missing epoch as current", () => {
    const todos: TodoItem[] = [
      { id: "a", content: "Untagged", status: "pending" },
      { id: "b", content: "Tagged", status: "pending", obligationEpochId: "todo-epoch-x" }
    ];
    expect(projectTodosForWire(todos, null).map((t) => t.current)).toEqual([true, true]);
    expect(projectTodosForWire(todos, "todo-epoch-y").map((t) => t.current)).toEqual([true, false]);
  });
});
