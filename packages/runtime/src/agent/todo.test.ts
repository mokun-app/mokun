import { describe, it, expect } from "vitest";
import {
  assignTodoIds,
  effectiveKind,
  formatTodoListForPrompt,
  mergeTodoLists,
  resolveTodoWriteMode,
  stripTodoListMarkers,
  type TodoItem
} from "./todo.js";

describe("assignTodoIds", () => {
  it("keeps supplied ids when unique", () => {
    const next = assignTodoIds(
      [],
      [
        { id: "a", content: "One", status: "pending" },
        { id: "b", content: "Two", status: "in_progress" }
      ]
    );
    expect(next.map((t) => t.id)).toEqual(["a", "b"]);
  });

  it("preserves id on rename when id is supplied", () => {
    const previous: TodoItem[] = [{ id: "stable-1", content: "Old name", status: "in_progress" }];
    const next = assignTodoIds(previous, [
      { id: "stable-1", content: "New name", status: "in_progress" }
    ]);
    expect(next).toEqual([{ id: "stable-1", content: "New name", status: "in_progress" }]);
  });

  it("preserves ids on reorder when ids are supplied", () => {
    const previous: TodoItem[] = [
      { id: "a", content: "A", status: "pending" },
      { id: "b", content: "B", status: "pending" }
    ];
    const next = assignTodoIds(previous, [
      { id: "b", content: "B", status: "in_progress" },
      { id: "a", content: "A", status: "pending" }
    ]);
    expect(next.map((t) => t.id)).toEqual(["b", "a"]);
    expect(next[0]!.status).toBe("in_progress");
  });

  it("prefers content match over executor-minted ids not in previous", () => {
    const previous: TodoItem[] = [{ id: "stable", content: "Ship UI", status: "pending" }];
    const next = assignTodoIds(previous, [
      { id: "todo-deadbeef-0", content: "Ship UI", status: "completed" }
    ]);
    expect(next[0]!.id).toBe("stable");
    expect(next[0]!.status).toBe("completed");
  });

  it("inherits kind from previous when draft omits it", () => {
    const previous: TodoItem[] = [
      {
        id: "v1",
        content: "Ship UI",
        status: "pending",
        kind: "verify_runtime"
      }
    ];
    const next = assignTodoIds(previous, [{ content: "Ship UI", status: "completed" }]);
    expect(next[0]).toMatchObject({
      id: "v1",
      status: "completed",
      kind: "verify_runtime"
    });
  });

  it("allows explicit kind override on replace", () => {
    const previous: TodoItem[] = [
      {
        id: "v1",
        content: "Ship UI",
        status: "pending",
        kind: "verify_project"
      }
    ];
    const next = assignTodoIds(previous, [
      { id: "v1", content: "Ship UI", status: "completed", kind: "work" }
    ]);
    expect(next[0]!.kind).toBe("work");
  });

  it("matches previous by content when draft has no id", () => {
    const previous: TodoItem[] = [
      { id: "keep-me", content: "Ship UI", status: "pending", kind: "work" }
    ];
    const next = assignTodoIds(previous, [{ content: "Ship UI", status: "completed" }]);
    expect(next[0]!.id).toBe("keep-me");
    expect(next[0]!.status).toBe("completed");
  });

  it("prefers same-epoch content match when duplicates exist", () => {
    const previous: TodoItem[] = [
      { id: "old", content: "Verify", status: "pending", obligationEpochId: "e1" },
      { id: "new", content: "Verify", status: "pending", obligationEpochId: "e2" }
    ];
    const next = assignTodoIds(previous, [
      { content: "Verify", status: "in_progress", obligationEpochId: "e2" }
    ]);
    expect(next[0]!.id).toBe("new");
  });
});

describe("todo write merge", () => {
  const previous: TodoItem[] = [
    { id: "a", content: "CSS-Duplikat .btn entfernen", status: "in_progress" },
    { id: "b", content: "Inline-Styles ersetzen", status: "pending" },
    { id: "c", content: "Tippfehler korrigieren", status: "pending" }
  ];

  it("patches a subset and keeps unmentioned items", () => {
    const next = mergeTodoLists(previous, [
      { id: "a", content: "", status: "completed" },
      { content: "Inline-Styles ersetzen", status: "in_progress" }
    ]);
    expect(next.map((t) => `${t.id}:${t.status}`)).toEqual([
      "a:completed",
      "b:in_progress",
      "c:pending"
    ]);
  });

  it("resolves omitted merge as merge when every item already exists", () => {
    expect(resolveTodoWriteMode(previous, [{ id: "a", content: "", status: "completed" }])).toBe(
      "merge"
    );
  });

  it("resolves omitted merge as replace when the plan is new", () => {
    expect(
      resolveTodoWriteMode(previous, [
        { content: "Rewrite homepage", status: "in_progress" },
        { content: "Add contact form", status: "pending" }
      ])
    ).toBe("replace");
  });
});

describe("effectiveKind", () => {
  it("defaults missing kind to work", () => {
    expect(effectiveKind({})).toBe("work");
    expect(effectiveKind({ kind: "verify_project" })).toBe("verify_project");
  });
});

describe("formatTodoListForPrompt", () => {
  it("returns empty string for empty list", () => {
    expect(formatTodoListForPrompt([])).toBe("");
  });

  it("formats status marks and includes mandate when in_progress exists", () => {
    const todos: TodoItem[] = [
      { id: "1", content: "Done step", status: "completed" },
      { id: "2", content: "Active step", status: "in_progress" },
      { id: "3", content: "Next step", status: "pending" }
    ];
    const text = formatTodoListForPrompt(todos);
    expect(text).toContain("Task list (1/3 done)");
    expect(text).toContain("✓ Done step");
    expect(text).toContain("▶ Active step");
    expect(text).toContain("• Next step");
    expect(text).toContain("merge: true");
  });
});

describe("stripTodoListMarkers", () => {
  it("removes list markup but never a word of the todo", () => {
    expect(stripTodoListMarkers("- [x] 1. Ship the release")).toBe("Ship the release");
    expect(stripTodoListMarkers("2) Write notes")).toBe("Write notes");
    expect(stripTodoListMarkers("Pending approval flow")).toBe("Pending approval flow");
    expect(stripTodoListMarkers("Done: tests")).toBe("Done: tests");
  });
});
