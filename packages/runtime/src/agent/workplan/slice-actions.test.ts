import { rm } from "node:fs/promises";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { insertSlice, replanSlices, type SlicePlanState } from "../slice-orchestrator.js";
import { handleWorkplanToolCall, updateActiveEpochSliceState } from "./tool.js";
import { makeTempDir } from "@mokun/core/test-support";

/** Single-conversation plan location (the pre-session path). */
const scopeOf = (workspaceRoot: string) => ({ workspaceRoot, sessionId: "" });

let root: string;

beforeEach(async () => {
  root = await makeTempDir("mokun-slice-actions-");
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("workplan slice actions", () => {
  it("replans and returns next_state", async () => {
    const initial: SlicePlanState = { slices: [], activeIndex: 0 };
    await updateActiveEpochSliceState(scopeOf(root), initial);
    const raw = await handleWorkplanToolCall("workplan", scopeOf(root), {
      action: "replan",
      slices: [
        { id: "a", title: "A", allowed_patterns: ["src/a/**"] },
        { id: "b", title: "B", allowed_patterns: ["src/b/**"] }
      ]
    });
    const parsed = JSON.parse(raw!) as { ok?: boolean; next_state?: { slices: unknown[] } };
    expect(parsed.ok).toBe(true);
    expect(parsed.next_state?.slices.length).toBe(2);
  });

  it("drops concept-prose allowed_patterns, fails open, and warns (plan-path regression)", async () => {
    const initial: SlicePlanState = { slices: [], activeIndex: 0 };
    await updateActiveEpochSliceState(scopeOf(root), initial);
    const raw = await handleWorkplanToolCall("workplan", scopeOf(root), {
      action: "replan",
      slices: [
        {
          id: "s1-core",
          title: "Core scene + procedural room generation + player controller",
          allowed_patterns: ["three.js ES modules", "AABB collision", "grid-based room generation"]
        }
      ]
    });
    const parsed = JSON.parse(raw!) as {
      ok?: boolean;
      warnings?: string[];
      message?: string;
      next_state?: { slices: Array<{ allowedPatterns: string[] }> };
    };
    expect(parsed.ok).toBe(true);
    expect(parsed.next_state?.slices[0]?.allowedPatterns).toEqual(["*"]);
    expect(parsed.warnings?.length).toBe(1);
    expect(parsed.warnings?.[0]).toContain("three.js ES modules");
    expect(parsed.warnings?.[0]).toContain("file paths/globs");
    expect(parsed.message).toContain("WARNING");
  });

  it("keeps valid globs and drops only the prose entries", async () => {
    const initial: SlicePlanState = { slices: [], activeIndex: 0 };
    await updateActiveEpochSliceState(scopeOf(root), initial);
    const raw = await handleWorkplanToolCall("workplan", scopeOf(root), {
      action: "replan",
      slices: [
        {
          id: "s1",
          title: "Core",
          allowed_patterns: ["js/*.js", "grid-based room generation", "index.html"]
        }
      ]
    });
    const parsed = JSON.parse(raw!) as {
      ok?: boolean;
      warnings?: string[];
      next_state?: { slices: Array<{ allowedPatterns: string[] }> };
    };
    expect(parsed.ok).toBe(true);
    expect(parsed.next_state?.slices[0]?.allowedPatterns).toEqual(["js/*.js", "index.html"]);
    expect(parsed.warnings?.[0]).toContain("grid-based room generation");
  });

  it("inserts a detour slice after the active slice", () => {
    const base = replanSlices(
      {
        slices: [{ id: "1", title: "One", allowedPatterns: ["*"], acceptanceChecks: [] }],
        activeIndex: 0
      },
      [{ id: "1", title: "One", allowedPatterns: ["*"], acceptanceChecks: [] }]
    );
    const next = insertSlice(base, 1, {
      id: "detour",
      title: "Detour",
      allowedPatterns: ["src/lib/auth.ts"],
      acceptanceChecks: ["verify auth"]
    });
    expect(next.slices.length).toBe(2);
    expect(next.slices[1]?.id).toBe("detour");
  });

  it("allows replan that collapses slice scope (steer-only, no harness veto)", async () => {
    const initial: SlicePlanState = {
      slices: [
        {
          id: "runnable-core",
          title: "Runnable core",
          allowedPatterns: ["index.html", "css/**", "js/**", "assets/**"],
          acceptanceChecks: ["smoke"],
          requiredHarnessChecks: ["workspace_web_smoke"]
        },
        {
          id: "modular-core",
          title: "Modular core",
          allowedPatterns: ["js/**"],
          acceptanceChecks: ["no redeclare"],
          requiredHarnessChecks: ["workspace_consistency_check"]
        }
      ],
      activeIndex: 0
    };
    await updateActiveEpochSliceState(scopeOf(root), initial);
    expect(initial.slices.some((s) => s.id === "runnable-core")).toBe(true);
    expect(initial.slices.some((s) => s.id === "modular-core")).toBe(true);

    const raw = await handleWorkplanToolCall("workplan", scopeOf(root), {
      action: "replan",
      slices: [
        {
          id: "core",
          title: "Runnable core — single HTML file",
          allowed_patterns: ["index.html"]
        }
      ]
    });
    const parsed = JSON.parse(raw!) as {
      ok?: boolean;
      next_state?: { slices: Array<{ id: string }> };
    };
    expect(parsed.ok).toBe(true);
    expect(parsed.next_state?.slices[0]?.id).toBe("core");
  });
});
