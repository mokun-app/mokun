import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { planningToolSurface } from "../../tools/agent-tools.js";
import {
  activeWorkplanEpoch,
  emptyWorkplan,
  loadWorkplan,
  saveWorkplan,
  upsertWorkplanEpoch
} from "./store.js";
import {
  applyWorkplanToolResult,
  handleWorkplanToolCall,
  updateActiveEpochSliceState
} from "./tool.js";
import { handleWorkplanToolCall as handlePlanningFrontdoor } from "../../tools/definitions/handlers/workplan-tool-handlers.js";
import { sliceStateFromEpoch } from "./slice-view.js";
import type { SlicePlanState } from "../slice-orchestrator.js";
import { makeTempDir } from "@mokun/core/test-support";

/** Single-conversation plan location (the pre-session path). */
const scopeOf = (workspaceRoot: string) => ({ workspaceRoot, sessionId: "" });

let root: string;

beforeEach(async () => {
  root = await makeTempDir("mokun-workplan-tool-");
  const now = new Date().toISOString();
  const epoch = {
    id: "epoch-test",
    goal: "Build app",
    openedAt: now,
    updatedAt: now,
    status: "active" as const,
    steps: [
      {
        id: "s1",
        title: "Scaffold",
        requirements: [],
        allowedPatterns: ["index.html", "js/**"],
        acceptanceChecks: ["page renders"],
        requiredHarnessChecks: ["workspace_web_smoke" as const]
      }
    ],
    layout: [],
    conventions: [],
    activeStepId: "s1"
  };
  await saveWorkplan(scopeOf(root), upsertWorkplanEpoch(emptyWorkplan(), epoch));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("workplan unified tool", () => {
  it("frontdoor refuses the retired todos scope", async () => {
    const out = await handlePlanningFrontdoor(
      "workplan",
      root,
      { scope: "todos", action: "update", todos: [{ content: "Implement", status: "pending" }] },
      ""
    );
    expect(JSON.parse(out!)).toMatchObject({ ok: false });
  });

  it("frontdoor delegates project-map actions to the existing map owner", async () => {
    const out = await handlePlanningFrontdoor(
      "workplan",
      root,
      {
        scope: "project_map",
        action: "status"
      },
      ""
    );
    expect(JSON.parse(out!)).toMatchObject({ ok: true, active: false });
  });

  it("returns null for a non-workplan tool name (dispatch passthrough)", async () => {
    expect(await handleWorkplanToolCall("shell_exec", scopeOf(root), {})).toBeNull();
  });

  // --- CQR-01: mutating tool path refuses to clobber incompatible stores ---

  it("refuses a mutation when the store was written by a newer schema (CQR-01)", async () => {
    await rm(root, { recursive: true, force: true });
    root = await makeTempDir("mokun-workplan-tool-future-");
    const workplanFile = path.join(root, ".mokun", "workplan.json");
    await mkdir(path.dirname(workplanFile), { recursive: true });
    await writeFile(
      workplanFile,
      JSON.stringify({ schemaVersion: 99, data: { fromTheFuture: true } }),
      "utf8"
    );
    const original = await readFile(workplanFile, "utf8");

    const out = await handleWorkplanToolCall("workplan", scopeOf(root), {
      action: "add_step",
      title: "Overwrite future data"
    });
    expect(JSON.parse(out!)).toMatchObject({ ok: false, error: /newer Mokun version/ });

    // The future-version file stays byte-identical; no fresh workplan was
    // written, no quarantine sidecar appeared.
    expect(await readFile(workplanFile, "utf8")).toBe(original);
    const entries = await readdir(path.dirname(workplanFile));
    expect(entries).toEqual(["workplan.json"]);
    // And no phantom workplan materialized anywhere:
    await expect(loadWorkplan(scopeOf(root))).rejects.toThrow(/newer-schema/);
  });

  it("accepts plan as add_step when a title is present", async () => {
    const out = await handleWorkplanToolCall("workplan", scopeOf(root), {
      action: "plan",
      title: "Draw the battle"
    });
    expect(JSON.parse(out!).ok).toBe(true);
    const epoch = activeWorkplanEpoch((await loadWorkplan(scopeOf(root)))!)!;
    expect(epoch.steps.some((s) => s.title === "Draw the battle")).toBe(true);
  });

  it("adds steps natively onto the epoch", async () => {
    const out = await handleWorkplanToolCall("workplan", scopeOf(root), {
      action: "add_step",
      step_id: "step-1",
      title: "Build header"
    });
    expect(JSON.parse(out!).ok).toBe(true);
    const epoch = activeWorkplanEpoch((await loadWorkplan(scopeOf(root)))!)!;
    expect(epoch.steps.map((s) => s.id)).toContain("step-1");
  });

  it("replans slices natively and round-trips through the epoch", async () => {
    const out = await handleWorkplanToolCall("workplan", scopeOf(root), {
      action: "replan",
      slices: [
        { id: "s1", title: "Core", allowed_patterns: ["src/**"] },
        { id: "s2", title: "Polish", allowed_patterns: ["css/**"] }
      ]
    });
    const parsed = JSON.parse(out!);
    expect(parsed.ok).toBe(true);
    expect(parsed.next_state.slices.map((s: { id: string }) => s.id)).toEqual(["s1", "s2"]);
    const epoch = activeWorkplanEpoch((await loadWorkplan(scopeOf(root)))!)!;
    expect(sliceStateFromEpoch(epoch)?.slices.map((s) => s.id)).toEqual(["s1", "s2"]);
  });

  it("accepts steps[] as a slices[] alias on replan", async () => {
    const out = await handleWorkplanToolCall("workplan", scopeOf(root), {
      action: "replan",
      steps: [
        { id: "slice-1", title: "Core", phase: "build" },
        { id: "slice-2", title: "Polish", phase: "finish" }
      ]
    });
    const parsed = JSON.parse(out!);
    expect(parsed.ok).toBe(true);
    expect(parsed.next_state.slices.map((s: { id: string }) => s.id)).toEqual([
      "slice-1",
      "slice-2"
    ]);
  });

  it("preserves slice ids when a later replan invents slice1 vs slice-1", async () => {
    await handleWorkplanToolCall("workplan", scopeOf(root), {
      action: "replan",
      slices: [
        { id: "slice-1", title: "Core", allowed_patterns: ["*"] },
        { id: "slice-2", title: "Polish", allowed_patterns: ["*"] }
      ]
    });
    const out = await handleWorkplanToolCall("workplan", scopeOf(root), {
      action: "replan",
      slices: [
        { id: "slice1", title: "Core", allowed_patterns: ["*"] },
        { id: "slice2", title: "Polish", allowed_patterns: ["*"] }
      ]
    });
    const parsed = JSON.parse(out!);
    expect(parsed.ok).toBe(true);
    expect(parsed.next_state.slices.map((s: { id: string }) => s.id)).toEqual([
      "slice-1",
      "slice-2"
    ]);
  });

  it("drops prose allowed_patterns with warnings (fixture 01 semantics)", async () => {
    const out = await handleWorkplanToolCall("workplan", scopeOf(root), {
      action: "insert_slice",
      slice: {
        id: "detour",
        title: "Detour",
        allowed_patterns: ["AABB collision", "src/physics.ts"]
      }
    });
    const parsed = JSON.parse(out!);
    expect(parsed.ok).toBe(true);
    expect(parsed.warnings?.length).toBeGreaterThan(0);
    expect(parsed.next_state.slices.some((s: { id: string }) => s.id === "detour")).toBe(true);
    const inserted = parsed.next_state.slices.find((s: { id: string }) => s.id === "detour");
    expect(inserted.allowedPatterns).toEqual(["src/physics.ts"]);
  });

  it("updateActiveEpochSliceState persists derived state", async () => {
    await updateActiveEpochSliceState(scopeOf(root), {
      slices: [
        {
          id: "a",
          title: "A",
          allowedPatterns: ["a/**"],
          acceptanceChecks: []
        }
      ],
      activeIndex: 0
    });
    const epoch = activeWorkplanEpoch((await loadWorkplan(scopeOf(root)))!)!;
    expect(epoch.activeStepId).toBe("a");
    expect(epoch.steps.find((s) => s.id === "a")?.allowedPatterns).toEqual(["a/**"]);
  });

  it("resolves complete_step synonym modularize → modular when that slice is active", async () => {
    await updateActiveEpochSliceState(scopeOf(root), {
      slices: [
        {
          id: "core",
          title: "Runnable core",
          allowedPatterns: ["index.html", "js/main.js"],
          acceptanceChecks: [],
          requiredHarnessChecks: ["workspace_web_smoke"]
        },
        {
          id: "modular",
          title: "Extract modular structure",
          allowedPatterns: ["js/**"],
          acceptanceChecks: []
        },
        {
          id: "verify",
          title: "Verify",
          allowedPatterns: ["*"],
          acceptanceChecks: []
        }
      ],
      activeIndex: 1
    });
    const out = await handleWorkplanToolCall("workplan", scopeOf(root), {
      action: "complete_step",
      step_id: "modularize"
    });
    const parsed = JSON.parse(out!) as {
      ok?: boolean;
      step_id?: string;
      resolved_from?: string;
      active_step_id?: string;
    };
    expect(parsed.ok).toBe(true);
    expect(parsed.step_id).toBe("modular");
    expect(parsed.resolved_from).toBe("modularize");
    expect(parsed.active_step_id).toBe("verify");
  });

  it("complete_step on active slice advances active_step_id", async () => {
    await updateActiveEpochSliceState(scopeOf(root), {
      slices: [
        {
          id: "core",
          title: "Runnable core",
          allowedPatterns: ["index.html"],
          acceptanceChecks: []
        },
        {
          id: "modular",
          title: "Extract modular structure",
          allowedPatterns: ["js/**"],
          acceptanceChecks: []
        }
      ],
      activeIndex: 0
    });
    const out = await handleWorkplanToolCall("workplan", scopeOf(root), {
      action: "complete_step",
      step_id: "core"
    });
    const parsed = JSON.parse(out!) as {
      ok?: boolean;
      active_step_id?: string;
      next_state?: SlicePlanState;
    };
    expect(parsed.ok).toBe(true);
    expect(parsed.active_step_id).toBe("modular");
    expect(parsed.next_state?.slices.map((s) => s.id)).toEqual(["core", "modular"]);
    expect(parsed.next_state?.activeIndex).toBe(1);
    const epoch = activeWorkplanEpoch((await loadWorkplan(scopeOf(root)))!)!;
    expect(epoch.activeStepId).toBe("modular");
    expect(epoch.steps.find((s) => s.id === "core")?.status).toBe("done");
  });

  it("applyWorkplanToolResult advances loop state from complete_step next_state", async () => {
    const stale: SlicePlanState = {
      slices: [
        {
          id: "runnable-core",
          title: "Runnable core",
          allowedPatterns: ["index.html", "js/main.js"],
          acceptanceChecks: []
        },
        {
          id: "modular-core",
          title: "Extract modules",
          allowedPatterns: ["js/config.js", "js/main.js"],
          acceptanceChecks: []
        }
      ],
      activeIndex: 0
    };
    const advanced = applyWorkplanToolResult(
      stale,
      JSON.stringify({
        ok: true,
        action: "complete",
        step_id: "runnable-core",
        active_step_id: "modular-core",
        next_state: { ...stale, activeIndex: 1 }
      })
    );
    expect(advanced?.activeIndex).toBe(1);
    expect(advanced?.slices[1]?.id).toBe("modular-core");
  });

  it("applyWorkplanToolResult does not echo stale loop state without next_state", () => {
    const stale: SlicePlanState = {
      slices: [
        {
          id: "runnable-core",
          title: "Runnable core",
          allowedPatterns: ["js/main.js"],
          acceptanceChecks: []
        }
      ],
      activeIndex: 0
    };
    // Historical complete_step shape — must not look like an update.
    expect(
      applyWorkplanToolResult(
        stale,
        JSON.stringify({
          ok: true,
          action: "complete",
          step_id: "runnable-core",
          active_step_id: "modular-core"
        })
      )
    ).toBeNull();
  });

  it("post-effect apply then persist does not clobber advanced activeStepId", async () => {
    await updateActiveEpochSliceState(scopeOf(root), {
      slices: [
        {
          id: "runnable-core",
          title: "Runnable core",
          allowedPatterns: ["index.html", "js/main.js"],
          acceptanceChecks: []
        },
        {
          id: "modular-core",
          title: "Extract modules",
          allowedPatterns: ["js/config.js", "js/main.js"],
          acceptanceChecks: []
        }
      ],
      activeIndex: 0
    });
    const out = await handleWorkplanToolCall("workplan", scopeOf(root), {
      action: "complete_step",
      step_id: "runnable-core"
    });
    const staleLoop: SlicePlanState = {
      slices: [
        {
          id: "runnable-core",
          title: "Runnable core",
          allowedPatterns: ["index.html", "js/main.js"],
          acceptanceChecks: []
        },
        {
          id: "modular-core",
          title: "Extract modules",
          allowedPatterns: ["js/config.js", "js/main.js"],
          acceptanceChecks: []
        }
      ],
      activeIndex: 0
    };
    const next = applyWorkplanToolResult(staleLoop, out!);
    expect(next?.activeIndex).toBe(1);
    await updateActiveEpochSliceState(scopeOf(root), next!);
    const epoch = activeWorkplanEpoch((await loadWorkplan(scopeOf(root)))!)!;
    expect(epoch.activeStepId).toBe("modular-core");
  });

  it("rejects unknown step_id with valid_step_ids", async () => {
    const out = await handleWorkplanToolCall("workplan", scopeOf(root), {
      action: "complete_step",
      step_id: "definitely-not-a-step"
    });
    const parsed = JSON.parse(out!) as {
      ok?: boolean;
      valid_step_ids?: string[];
      error?: string;
    };
    expect(parsed.ok).toBe(false);
    expect(parsed.valid_step_ids).toContain("s1");
    expect(parsed.error).toMatch(/Unknown step_id/);
  });

  it("status includes valid_step_ids and active_step_id", async () => {
    const out = await handleWorkplanToolCall("workplan", scopeOf(root), { action: "status" });
    const parsed = JSON.parse(out!) as {
      ok?: boolean;
      valid_step_ids?: string[];
      active_step_id?: string | null;
    };
    expect(parsed.ok).toBe(true);
    expect(parsed.valid_step_ids).toContain("s1");
    expect(parsed.active_step_id).toBe("s1");
  });

  it("complete_step on an already-advanced slice is idempotent", async () => {
    await updateActiveEpochSliceState(scopeOf(root), {
      slices: [
        {
          id: "core",
          title: "Runnable core",
          allowedPatterns: ["index.html"],
          acceptanceChecks: []
        },
        {
          id: "modular",
          title: "Extract modular structure",
          allowedPatterns: ["js/**"],
          acceptanceChecks: []
        }
      ],
      activeIndex: 1
    });
    const out = await handleWorkplanToolCall("workplan", scopeOf(root), {
      action: "complete_step",
      step_id: "core"
    });
    const parsed = JSON.parse(out!) as {
      ok?: boolean;
      already_advanced?: boolean;
      active_step_id?: string;
      message?: string;
    };
    expect(parsed.ok).toBe(true);
    expect(parsed.already_advanced).toBe(true);
    expect(parsed.active_step_id).toBe("modular");
    expect(parsed.message).toMatch(/already behind/i);
  });
});

describe("workplan tool surface", () => {
  it("offers one workplan tool (no legacy pair fallback)", () => {
    expect(planningToolSurface().map((t) => t.function.name)).toEqual(["workplan"]);
  });
});

it("preserves a future inner workplan schema through reads and direct saves", async () => {
  const workspace = await makeTempDir("mokun-workplan-inner-future-");
  try {
    await mkdir(path.join(workspace, ".mokun"), { recursive: true });
    const file = path.join(workspace, ".mokun/workplan.json");
    const original = JSON.stringify({
      schemaVersion: 3,
      data: { schemaVersion: 99, epochs: [], activeEpochId: null }
    });
    await writeFile(file, original);
    await expect(loadWorkplan(scopeOf(workspace))).rejects.toThrow(/newer-schema/);
    await expect(
      saveWorkplan(scopeOf(workspace), { schemaVersion: 2, activeEpochId: null, epochs: [] })
    ).rejects.toThrow(/newer-schema/);
    expect(await readFile(file, "utf8")).toBe(original);
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
});

it("keeps both updates when two callers change one workplan at once", async () => {
  const scope = scopeOf(await makeTempDir("mokun-workplan-parallel-"));
  await handleWorkplanToolCall("workplan", scope, {
    action: "plan",
    steps: [
      { id: "a", title: "Draft the outline" },
      { id: "b", title: "Check the figures" }
    ]
  });

  await Promise.all(
    ["a", "b"].map((step_id) =>
      handleWorkplanToolCall("workplan", scope, { action: "complete_step", step_id })
    )
  );

  const epoch = activeWorkplanEpoch((await loadWorkplan(scope))!)!;
  expect(epoch.steps.map((step) => step.status)).toEqual(["done", "done"]);
});
