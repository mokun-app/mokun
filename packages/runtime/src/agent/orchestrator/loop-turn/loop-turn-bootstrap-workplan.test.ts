import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { makeTempDir } from "@mokun/core/test-support";
import { defaultTaskHarnessContext } from "../../task-harness/task-harness-types.js";
import type { TaskHarnessContext } from "../../greenfield-task-detection.js";
import type { SlicePlanState } from "../../workplan/slice-orchestrator.js";
import { updateActiveEpochSliceState } from "../../workplan/tool.js";
import { activeWorkplanEpoch, loadWorkplan } from "../../workplan/store.js";
import { sliceStateFromEpoch } from "../../workplan/slice-view.js";
import { openSubmitWorkplan, resolveSubmitSlicePlan } from "./loop-turn-bootstrap-workplan.js";

const NAMED_PATHS_PROMPT =
  "Fix the failing tests across src/a.ts src/b.ts src/c.ts src/d.ts and keep the API stable.";
/** Any submit keeps an epoch with open slices; its wording is never read. */
const FOLLOW_UP_PROMPT = `continue — ${NAMED_PATHS_PROMPT}`;

const LARGE_EXISTING: TaskHarnessContext = {
  ...defaultTaskHarnessContext(),
  occupancy: "existing",
  largeTask: true,
  greenfield: false
};

async function existingTree(): Promise<string> {
  const root = await makeTempDir("mokun-submit-slices-");
  await mkdir(path.join(root, "src"), { recursive: true });
  for (const file of ["a.ts", "b.ts", "c.ts", "d.ts"]) {
    await writeFile(path.join(root, "src", file), "export {};\n", "utf8");
  }
  return root;
}

async function resolve(root: string, userMessage: string): Promise<SlicePlanState | null> {
  const cursor = await openSubmitWorkplan({
    scope: { workspaceRoot: root, sessionId: "" },
    userMessage,
    harness: LARGE_EXISTING
  });
  return resolveSubmitSlicePlan(cursor);
}

async function storedSlices(root: string): Promise<SlicePlanState | null> {
  const stored = await loadWorkplan({ workspaceRoot: root, sessionId: "" });
  const epoch = stored ? activeWorkplanEpoch(stored) : null;
  return epoch ? sliceStateFromEpoch(epoch) : null;
}

describe("resolveSubmitSlicePlan", () => {
  it("invents no slices from paths named in a large request on an existing tree", async () => {
    const root = await existingTree();

    expect(await resolve(root, NAMED_PATHS_PROMPT)).toBeNull();
    expect((await storedSlices(root))?.slices ?? []).toEqual([]);
  });

  it("keeps model-authored slices persisted on the active epoch", async () => {
    const root = await existingTree();
    await updateActiveEpochSliceState(
      { workspaceRoot: root, sessionId: "" },
      {
        slices: [
          { id: "api", title: "API", allowedPatterns: ["src/a.ts"], acceptanceChecks: ["ok"] },
          { id: "ui", title: "UI", allowedPatterns: ["src/b.ts"], acceptanceChecks: ["ok"] }
        ],
        activeIndex: 1
      }
    );

    const resolved = await resolve(root, FOLLOW_UP_PROMPT);
    expect(resolved?.slices.map((s) => s.id)).toEqual(["api", "ui"]);
    expect(resolved?.activeIndex).toBe(1);
  });

  it("clears a persisted invented brownfield default from an older epoch", async () => {
    const root = await existingTree();
    await updateActiveEpochSliceState(
      { workspaceRoot: root, sessionId: "" },
      {
        slices: [
          {
            id: "slice-1",
            title: "Slice 1: foundation & core wiring",
            allowedPatterns: ["*"],
            acceptanceChecks: []
          },
          {
            id: "slice-2",
            title: "Slice 2: remaining features & polish",
            allowedPatterns: ["*"],
            acceptanceChecks: []
          }
        ],
        activeIndex: 0
      }
    );

    expect(await resolve(root, FOLLOW_UP_PROMPT)).toBeNull();
    expect((await storedSlices(root))?.slices ?? []).toEqual([]);
  });
});
