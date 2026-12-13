import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { makeTempDir } from "@mokun/core/test-support";
import { beforeEach, describe, expect, it } from "vitest";

import { detectTaskHarnessContext } from "../greenfield-task-detection.js";
import { applySpecSummaryToEpoch } from "./bootstrap-steps.js";
import { ensureWorkplanForSubmit } from "./migrate.js";
import { readSpecGoal } from "./spec-distill.js";
import { activeWorkplanEpoch, loadWorkplan } from "./store.js";
import { handleWorkplanToolCall } from "./tool.js";
import type { WorkplanScope } from "./types.js";

let scope: WorkplanScope;

beforeEach(async () => {
  scope = { workspaceRoot: await makeTempDir("mokun-workplan-state-"), sessionId: "" };
});

async function call(args: Record<string, unknown>): Promise<Record<string, any>> {
  return JSON.parse((await handleWorkplanToolCall("workplan", scope, args))!);
}

const REQUEST = "Start the dev server and the containers, open the frontend, rename a tab";

describe("spec goal is real prose, never markup", () => {
  it("skips logo blocks, badges, comments, front matter, fences and tables", async () => {
    const root = scope.workspaceRoot;
    await writeFile(
      path.join(root, "README.md"),
      [
        "---",
        "title: ignored",
        "---",
        "<!-- generated -->",
        '<p align="center">',
        '  <img src="logo.png" width="120">',
        "</p>",
        "[![build](https://ci.example/badge.svg)](https://ci.example)",
        "```sh",
        "make all",
        "```",
        "| a | b |",
        "",
        "A shared shopping list for flatmates.",
        ""
      ].join("\n")
    );
    expect(await readSpecGoal(root, ["README.md"])).toBe("A shared shopping list for flatmates.");
    await writeFile(
      path.join(root, "logo-only.md"),
      '<p align="center">\n<img src="x.png">\n</p>\n'
    );
    expect(await readSpecGoal(root, ["logo-only.md"])).toBeUndefined();
  });

  it("keeps the request as the goal; a spec title only fills a blank one", async () => {
    await writeFile(path.join(scope.workspaceRoot, "SPEC.md"), "# Inventory app\n");
    const workplan = await ensureWorkplanForSubmit(scope, REQUEST);
    const epoch = activeWorkplanEpoch(workplan)!;
    const withSpec = await applySpecSummaryToEpoch(scope.workspaceRoot, epoch, ["SPEC.md"]);
    expect(withSpec.goal).toBe(REQUEST);
    expect(withSpec.specSources).toEqual(["SPEC.md"]);
    const blank = await applySpecSummaryToEpoch(scope.workspaceRoot, { ...epoch, goal: "" }, [
      "SPEC.md"
    ]);
    expect(blank.goal).toBe("Inventory app");
  });

  it("does not count a README as a spec once the tree has code", async () => {
    const root = scope.workspaceRoot;
    await writeFile(path.join(root, "package.json"), "{}\n");
    await mkdir(path.join(root, "src"), { recursive: true });
    for (const name of ["a.ts", "b.ts", "c.ts"]) {
      await writeFile(path.join(root, "src", name), "export {};\n");
    }
    await writeFile(path.join(root, "README.md"), "# Project\n");
    await writeFile(path.join(root, "SPEC.md"), "# Spec\n");
    const ctx = await detectTaskHarnessContext({ workspaceRoot: root, userMessage: REQUEST });
    expect(ctx.occupancy).toBe("existing");
    expect(ctx.specMarkdownPaths).toEqual(["SPEC.md"]);
  });
});

describe("step authoring on a request-opened epoch", () => {
  it("drops the seeded placeholder and numbers generated ids from 1", async () => {
    await ensureWorkplanForSubmit(scope, REQUEST);
    const first = await call({ action: "add_step", title: "Start the dev server" });
    expect(first.added).toEqual(["step-1"]);
    const second = await call({ action: "add_step", title: "Start Docker" });
    expect(second.added).toEqual(["step-2"]);
    const batch = await call({
      action: "add_step",
      steps: [{ title: "Open the frontend" }, { id: "rename", title: "Rename a tab" }]
    });
    expect(batch.added).toEqual(["step-3", "rename"]);
    const status = await call({ action: "status" });
    expect(status.valid_step_ids).toEqual(["step-1", "step-2", "step-3", "rename"]);
  });

  it("keeps the placeholder while the model has authored nothing", async () => {
    await ensureWorkplanForSubmit(scope, REQUEST);
    expect((await call({ action: "status" })).valid_step_ids).toEqual(["implementation"]);
  });
});

describe("active step identity for plain steps", () => {
  it("reports the started step in every response until it is finished", async () => {
    await ensureWorkplanForSubmit(scope, REQUEST);
    await call({ action: "add_step", steps: [{ title: "One" }, { title: "Two" }] });
    expect((await call({ action: "status" })).active_step_id).toBeNull();

    const started = await call({ action: "start_step", step_id: "step-2" });
    expect(started.active_step_id).toBe("step-2");
    expect((await call({ action: "status" })).active_step_id).toBe("step-2");

    const done = await call({ action: "complete_step", step_id: "step-2" });
    expect(done.active_step_id).toBeNull();
    expect((await call({ action: "status" })).active_step_id).toBeNull();
  });
});

describe("cancelled steps", () => {
  it("stores cancel_step as cancelled and keeps it out of the progress count", async () => {
    await ensureWorkplanForSubmit(scope, REQUEST);
    await call({ action: "add_step", steps: [{ title: "One" }, { title: "Two" }] });
    await call({ action: "complete_step", step_id: "step-1" });
    const cancelled = await call({ action: "cancel_step", step_id: "step-2" });
    expect(cancelled.ok).toBe(true);

    const epoch = activeWorkplanEpoch((await loadWorkplan(scope))!)!;
    expect(epoch.steps.map((step) => step.status)).toEqual(["done", "cancelled"]);
    expect((await call({ action: "status" })).steps.progress).toBe("1/1");
  });
});

describe("plan starts a fresh plan for a later request", () => {
  async function oldRequestWithOpenSteps(): Promise<void> {
    await ensureWorkplanForSubmit(scope, "Fix the login form");
    await call({ action: "add_step", steps: [{ title: "Find the bug" }, { title: "Patch it" }] });
    await call({ action: "complete_step", step_id: "step-1" });
  }

  it("applies the given slices and supersedes the old epoch's steps", async () => {
    await oldRequestWithOpenSteps();
    const planned = await call({
      action: "plan",
      slices: [
        { id: "api", title: "Add the endpoint", allowed_patterns: ["src/api/**"] },
        { id: "ui", title: "Add the screen", allowed_patterns: ["src/ui/**"] }
      ]
    });
    expect(planned.ok).toBe(true);
    expect(planned.action).toBe("plan");
    expect(planned.next_state.slices.map((s: { id: string }) => s.id)).toEqual(["api", "ui"]);
    expect(planned.superseded_step_ids).toEqual(["step-1", "step-2"]);

    const status = await call({ action: "status" });
    expect(status.valid_step_ids).toEqual(["api", "ui"]);
    expect(status.slices.active).toBe(true);

    const stored = (await loadWorkplan(scope))!;
    expect(stored.epochs.map((e) => e.status)).toEqual(["superseded", "active"]);
    expect(activeWorkplanEpoch(stored)!.goal).toBe("Fix the login form");
  });

  it("plans steps on an epoch that only holds the placeholder without superseding", async () => {
    await ensureWorkplanForSubmit(scope, REQUEST);
    const planned = await call({ action: "plan", steps: [{ title: "Only step" }] });
    expect(planned.added).toEqual(["step-1"]);
    expect(planned.superseded_step_ids).toBeUndefined();
    expect((await loadWorkplan(scope))!.epochs).toHaveLength(1);
  });

  it("says what to call instead when plan carries nothing to apply", async () => {
    await oldRequestWithOpenSteps();
    const refused = await call({ action: "plan" });
    expect(refused.ok).toBe(false);
    expect(refused.error).toContain("action=status");
    expect(refused.error).toContain("replan");
    expect((await call({ action: "status" })).valid_step_ids).toEqual(["step-1", "step-2"]);
  });
});
