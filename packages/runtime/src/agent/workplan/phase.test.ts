import { describe, expect, it } from "vitest";
import { pathFromStructureStepTitle, projectWorkplanStepStatuses } from "./progress-projection.js";
import type { WorkplanEpoch } from "./types.js";
import { formatWorkplanPrompt } from "./render.js";

function epoch(steps: WorkplanEpoch["steps"]): WorkplanEpoch {
  return {
    id: "e1",
    goal: "Build CMS",
    openedAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    status: "active",
    steps,
    layout: [],
    conventions: []
  };
}

describe("projectWorkplanStepStatuses", () => {
  it("marks structure steps done when the file exists", () => {
    const e = epoch([
      {
        id: "map-1",
        title: "Create src/lib/auth.ts (auth)",
        requirements: [],
        status: "pending",
        notes: ["structure"]
      },
      {
        id: "verify",
        title: "Verify",
        requirements: [],
        status: "pending",
        notes: ["verify"]
      }
    ]);
    const projected = projectWorkplanStepStatuses({
      epoch: e,
      workspaceRoot: "/tmp",
      pathExists: (rel) => rel === "src/lib/auth.ts"
    });
    expect(projected.get("map-1")).toBe("done");
    expect(projected.get("verify")).toBe("pending");
    expect(pathFromStructureStepTitle("Create src/lib/auth.ts (auth)")).toBe("src/lib/auth.ts");
  });

  it.each([
    ["创建 src/lib/auth.ts（认证）"],
    ["Создать `src/lib/auth.ts` (авторизация)"],
    ["إنشاء src/lib/auth.ts (المصادقة)"]
  ])("names the structure path from a title in any script: %s", (title) => {
    expect(pathFromStructureStepTitle(title)).toBe("src/lib/auth.ts");
    const e = epoch([{ id: "map-1", title, requirements: [], notes: ["structure"] }]);
    const projected = projectWorkplanStepStatuses({
      epoch: e,
      workspaceRoot: "/tmp",
      pathExists: (rel) => rel === "src/lib/auth.ts"
    });
    expect(projected.get("map-1")).toBe("done");
  });

  it("projects a scaffold or deps step from its id and notes, never from title words", () => {
    const e = epoch([
      { id: "a", title: "Dependencies installieren", requirements: [], status: "pending" },
      { id: "deps", title: "依赖", requirements: [], status: "pending" }
    ]);
    const projected = projectWorkplanStepStatuses({
      epoch: e,
      workspaceRoot: "/tmp",
      pathExists: (rel) => rel === "package-lock.json"
    });
    expect(projected.get("a")).toBe("pending");
    expect(projected.get("deps")).toBe("done");
  });

  it("marks scaffold done when package.json + tsconfig exist", () => {
    const e = epoch([
      {
        id: "scaffold",
        title: "Scaffold configs",
        requirements: [],
        status: "pending",
        notes: ["foundation"]
      }
    ]);
    const projected = projectWorkplanStepStatuses({
      epoch: e,
      workspaceRoot: "/tmp",
      pathExists: (rel) => rel === "package.json" || rel === "tsconfig.json"
    });
    expect(projected.get("scaffold")).toBe("done");
  });

  it("surfaces projected status in the prompt", () => {
    const e = epoch([
      {
        id: "scaffold",
        title: "Scaffold",
        requirements: [],
        status: "pending",
        notes: ["foundation"]
      }
    ]);
    const projected = new Map([["scaffold", "done" as const]]);
    const prompt = formatWorkplanPrompt(e, { projectedStatuses: projected });
    expect(prompt).toContain("[done]");
    expect(prompt).toContain("projected from disk");
  });
});
