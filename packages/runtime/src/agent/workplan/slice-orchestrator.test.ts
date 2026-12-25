import { describe, expect, it } from "vitest";
import { detectLargeTaskFromMessage as detectLargeTask } from "../greenfield-task-detection.js";
import {
  extractMentionedPaths,
  formatSlicePlanMessage,
  isMokunHarnessPath,
  isInventedBrownfieldDefaultPlan,
  isLikelyRealProjectPath,
  isPathAllowedForSlice,
  parseWorkSlicesFromArgs,
  reconcileSliceIds,
  sanitizeSlicePatterns
} from "./slice-orchestrator.js";

describe("slice orchestrator", () => {
  it("detects large tasks from long design docs", () => {
    expect(detectLargeTask({ userMessage: "fix typo" })).toBe(false);
    expect(
      detectLargeTask({
        userMessage: "Implement src/a.ts src/b.ts src/c.ts src/d.ts with milestones"
      })
    ).toBe(true);
    const longSpec = `# Marketing Site\n${"detail line with enough content to exceed threshold.\n".repeat(80)}`;
    expect(detectLargeTask({ userMessage: longSpec })).toBe(true);
  });

  it("ignores technology names that look like .js paths", () => {
    expect(isLikelyRealProjectPath("Node.js")).toBe(false);
    expect(isLikelyRealProjectPath("Next.js")).toBe(false);
    expect(
      extractMentionedPaths("Use Node.js and Next.js with next.config.ts and package.json")
    ).toEqual(["next.config.ts", "package.json"]);
  });

  it("sanitizes concept prose out of allowed_patterns and fails open", () => {
    expect(
      sanitizeSlicePatterns(["three.js ES modules", "AABB collision", "grid-based room generation"])
    ).toEqual({
      patterns: ["*"],
      dropped: ["three.js ES modules", "AABB collision", "grid-based room generation"]
    });
    expect(sanitizeSlicePatterns(["js/*.js", "not a path", "index.html"])).toEqual({
      patterns: ["js/*.js", "index.html"],
      dropped: ["not a path"]
    });
    // Space-free concept words are still not paths.
    expect(
      sanitizeSlicePatterns(["MeshStandardMaterial", "PointLight/SpotLight", "css/**"])
    ).toEqual({
      patterns: ["css/**"],
      dropped: ["MeshStandardMaterial", "PointLight/SpotLight"]
    });
    expect(sanitizeSlicePatterns(["Makefile", ".gitignore", "src/*.ts"])).toEqual({
      patterns: ["Makefile", ".gitignore", "src/*.ts"],
      dropped: []
    });

    const warnings: string[] = [];
    const slices = parseWorkSlicesFromArgs(
      [{ id: "s1", title: "Core", allowed_patterns: ["three.js ES modules"] }],
      warnings
    );
    expect(slices[0]!.allowedPatterns).toEqual(["*"]);
    expect(isPathAllowedForSlice("js/Config.js", slices[0]!)).toBe(true);
    expect(warnings.length).toBe(1);
  });

  it("allows .mokun harness paths regardless of slice patterns", () => {
    const [active] = parseWorkSlicesFromArgs([
      { id: "s1", title: "Core", allowed_patterns: ["src/a.ts", "src/b.ts"] }
    ]);
    expect(isMokunHarnessPath(".mokun/project-map.json")).toBe(true);
    expect(isPathAllowedForSlice(".mokun/project-map.json", active!)).toBe(true);
    expect(isPathAllowedForSlice("src/c.ts", active!)).toBe(false);
  });

  it("formats slice plan message", () => {
    const message = formatSlicePlanMessage({
      slices: [
        {
          id: "scaffold",
          title: "Scaffold",
          allowedPatterns: ["*"],
          acceptanceChecks: ["configs exist"],
          requiredHarnessChecks: ["workspace_verify_project"]
        }
      ],
      activeIndex: 0
    });
    expect(message).toContain("SLICE PLAN");
    expect(message).toContain("ACTIVE");
    expect(message).toContain("entire workspace");
  });

  it("names the bookkeeping tool only when the surface offers it", () => {
    const state = {
      slices: [{ id: "a", title: "核心", allowedPatterns: ["*"], acceptanceChecks: ["ok"] }],
      activeIndex: 0
    };
    expect(formatSlicePlanMessage(state)).not.toContain("update_todo_list");
    expect(formatSlicePlanMessage(state, new Set(["workplan"]))).not.toContain("update_todo_list");
    expect(formatSlicePlanMessage(state, new Set(["update_todo_list"]))).toContain(
      "`update_todo_list`"
    );
  });

  it("recognizes the retired brownfield foundation/polish default", () => {
    expect(
      isInventedBrownfieldDefaultPlan([
        {
          id: "slice-1",
          title: "Slice 1: foundation & core wiring",
          allowedPatterns: ["*"],
          acceptanceChecks: [],
          requiredHarnessChecks: ["workspace_verify_project"]
        },
        {
          id: "slice-2",
          title: "Slice 2: remaining features & polish",
          allowedPatterns: ["*"],
          acceptanceChecks: [],
          requiredHarnessChecks: ["workspace_verify_project", "workspace_quality_scan"]
        }
      ])
    ).toBe(true);
  });

  it("formats an empty slice plan without inventing ACTIVE work", () => {
    expect(formatSlicePlanMessage({ slices: [], activeIndex: 0 })).toContain("No slice plan");
    expect(formatSlicePlanMessage({ slices: [], activeIndex: 0 })).not.toContain("ACTIVE");
  });

  it("authors no slice of its own: only the model's declared slices parse into a plan", () => {
    for (const absent of [undefined, null, "", "   ", [], "not json"]) {
      expect(parseWorkSlicesFromArgs(absent), String(absent)).toEqual([]);
    }
    expect(
      parseWorkSlicesFromArgs([{ title: "Wire the parser", allowed_patterns: ["src/**"] }])
    ).toHaveLength(1);
  });

  it("keeps slice ids stable across a replan in non-Latin scripts", () => {
    const slice = (id: string, title: string) => ({
      id,
      title,
      allowedPatterns: ["src/**"],
      acceptanceChecks: [],
      requiredHarnessChecks: []
    });
    for (const [a, b] of [
      ["解析器を作る", "テストを書く"],
      ["Написать парсер", "Добавить тесты"],
      ["كتابة المحلل", "إضافة الاختبارات"]
    ] as const) {
      const previous = [slice("s-a", a), slice("s-b", b)];
      const swapped = reconcileSliceIds(previous, [slice("x", b), slice("y", a)]);
      expect(swapped.map((entry) => entry.id)).toEqual(["s-b", "s-a"]);
    }
  });
});
