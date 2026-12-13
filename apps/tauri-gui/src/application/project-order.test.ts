import { describe, expect, it } from "vitest";
import { droppedOrder, reorderedIds, steppedIds, withProjectOrder } from "./project-order.js";
import type { ChatProjectSummary } from "./session-store.js";

function project(id: string, extra: Partial<ChatProjectSummary> = {}): ChatProjectSummary {
  return { id, name: id, ...extra };
}

const projects = [
  project("default-chat", { isSharedChatSpace: true }),
  project("p1", { pinned: true }),
  project("p2", { pinned: true }),
  project("a"),
  project("b"),
  project("c"),
  project("d", { design: { kind: "design" } as never })
];

describe("project order", () => {
  it("places a project before or after another one of its group, shared space and designs left out", () => {
    expect(reorderedIds(projects, "c", "a", "before")).toEqual(["p1", "p2", "c", "a", "b"]);
    expect(reorderedIds(projects, "a", "c", "after")).toEqual(["p1", "p2", "b", "c", "a"]);
  });

  it("refuses a move across the pinned boundary, onto itself or to where it already is", () => {
    expect(reorderedIds(projects, "a", "p1", "before")).toBeNull();
    expect(reorderedIds(projects, "p1", "b", "after")).toBeNull();
    expect(reorderedIds(projects, "a", "a", "after")).toBeNull();
    expect(reorderedIds(projects, "b", "a", "after")).toBeNull();
    expect(reorderedIds(projects, "gone", "a", "after")).toBeNull();
  });

  it("lets a drop on a neighbour swap by taking the other edge", () => {
    expect(droppedOrder(projects, "a", "b", "before")).toEqual({
      edge: "after",
      ids: ["p1", "p2", "b", "a", "c"]
    });
    expect(droppedOrder(projects, "b", "a", "after")).toEqual({
      edge: "before",
      ids: ["p1", "p2", "b", "a", "c"]
    });
    expect(droppedOrder(projects, "a", "c", "before")?.edge).toBe("before");
    expect(droppedOrder(projects, "a", "p1", "after")).toBeNull();
  });

  it("steps one place inside the group and stops at its ends", () => {
    expect(steppedIds(projects, "b", -1)).toEqual(["p1", "p2", "b", "a", "c"]);
    expect(steppedIds(projects, "b", 1)).toEqual(["p1", "p2", "a", "c", "b"]);
    expect(steppedIds(projects, "a", -1)).toBeNull();
    expect(steppedIds(projects, "p2", 1)).toBeNull();
    expect(steppedIds(projects, "c", 1)).toBeNull();
  });

  it("shows an order at once: the named projects first, the rest after in their order", () => {
    const next = withProjectOrder(projects, ["p1", "p2", "c", "a", "b"]);
    expect(next.map((entry) => entry.id)).toEqual(["p1", "p2", "c", "a", "b", "default-chat", "d"]);
  });
});
