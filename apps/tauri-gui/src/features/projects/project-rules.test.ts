import { describe, expect, it } from "vitest";
import { nextProjectAfterDelete, projectDeletable } from "./project-rules.js";

describe("project rules", () => {
  it("protects the shared space and the last project", () => {
    const alpha = { id: "a", name: "A", workspaceRoot: "/a" };
    expect(projectDeletable(alpha, [alpha])).toBe(false);
    expect(projectDeletable(alpha, [alpha, { id: "b" }])).toBe(true);
    expect(projectDeletable({ ...alpha, isSharedChatSpace: true }, [alpha, alpha])).toBe(false);
  });

  it("serves the pinned, then the most recently changed project after a delete", () => {
    const projects = [
      { id: "a", updatedAt: 10 },
      { id: "b", updatedAt: 30 },
      { id: "c", updatedAt: 5, pinned: true }
    ];
    expect(nextProjectAfterDelete("c", projects)?.id).toBe("b");
    expect(nextProjectAfterDelete("a", projects)?.id).toBe("c");
    expect(nextProjectAfterDelete("a", [{ id: "a" }])).toBeUndefined();
  });
});
