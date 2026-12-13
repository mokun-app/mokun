import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { activeWorkplanEpoch, loadWorkplan, saveWorkplan, upsertWorkplanEpoch } from "./store.js";
import { ensureWorkplanForSubmit, migrateLegacyWorkplan } from "./migrate.js";
import { makeTempDir } from "@mokun/core/test-support";

/** Single-conversation plan location (the pre-session path). */
const scopeOf = (workspaceRoot: string) => ({ workspaceRoot, sessionId: "" });

describe("migrateLegacyWorkplan", () => {
  it("adapts authored legacy plans without carrying their progress flags forward", async () => {
    const root = await makeTempDir("mokun-workplan-");
    await mkdir(path.join(root, ".mokun"));
    await writeFile(
      path.join(root, ".mokun", "implementation-plan.json"),
      JSON.stringify({
        version: 1,
        updatedAt: "2026-01-01T00:00:00.000Z",
        steps: [{ id: "core", title: "Implement core", status: "completed", note: "old progress" }]
      })
    );
    await writeFile(
      path.join(root, ".mokun", "slice-plan.json"),
      JSON.stringify({
        activeIndex: 0,
        slices: [
          {
            id: "verify",
            title: "Verify",
            allowedPatterns: ["src/**"],
            acceptanceChecks: ["Run workspace_verify_project"],
            requiredHarnessChecks: ["workspace_verify_project"]
          }
        ]
      })
    );
    await writeFile(
      path.join(root, ".mokun", "project-map.json"),
      JSON.stringify({
        version: 1,
        updatedAt: "2026-01-01T00:00:00.000Z",
        conventions: { naming: ["Use kebab-case paths"] },
        entries: [
          { path: "src/app.ts", status: "planned", role: "app.entry" },
          { path: "src/old.ts", status: "exists", role: "old" }
        ]
      })
    );
    try {
      const migrated = await migrateLegacyWorkplan(
        scopeOf(root),
        "Implement the requested application."
      );
      const epoch = activeWorkplanEpoch(migrated)!;
      expect(epoch.steps.map((step) => step.id)).toEqual(
        expect.arrayContaining(["core", "verify"])
      );
      expect(epoch.steps.find((step) => step.id === "verify")?.requirements[0]?.checkRefs).toEqual([
        "workspace_verify_project"
      ]);
      expect(epoch.layout).toEqual([{ path: "src/app.ts", role: "app.entry" }]);
      expect(epoch.conventions).toEqual(["Use kebab-case paths"]);
      expect(epoch).not.toHaveProperty("progress");
      expect((await loadWorkplan(scopeOf(root)))?.activeEpochId).toBe(epoch.id);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("keeps an epoch with open authored steps on any follow-up, in any language", async () => {
    const root = await makeTempDir("mokun-workplan-");
    try {
      const first = await ensureWorkplanForSubmit(scopeOf(root), "Build an interactive web game.");
      const epoch = activeWorkplanEpoch(first)!;
      await saveWorkplan(
        scopeOf(root),
        upsertWorkplanEpoch(first, {
          ...epoch,
          steps: [{ id: "polish", title: "Polish the game", requirements: [], status: "pending" }]
        })
      );
      for (const followUp of ["続けて", "continúa", "weiter"]) {
        const continued = await ensureWorkplanForSubmit(scopeOf(root), followUp);
        expect(continued.activeEpochId).toBe(first.activeEpochId);
      }
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("supersedes an epoch without open work when a distinct request arrives", async () => {
    const root = await makeTempDir("mokun-workplan-");
    try {
      const first = await ensureWorkplanForSubmit(scopeOf(root), "Build an interactive web game.");
      const next = await ensureWorkplanForSubmit(scopeOf(root), "Create a separate CLI utility.");
      expect(next.activeEpochId).not.toBe(first.activeEpochId);
      expect(next.epochs.find((epoch) => epoch.id === first.activeEpochId)?.status).toBe(
        "superseded"
      );
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("does not invent workplan checkRefs from incidental skill-doc keywords", async () => {
    const root = await makeTempDir("mokun-workplan-docs-");
    await writeFile(path.join(root, "SKILL.md"), "# Skill\n");
    try {
      const workplan = await ensureWorkplanForSubmit(
        scopeOf(root),
        "Please update the skill: Button padding change from px-[24px] to px-6."
      );
      const epoch = activeWorkplanEpoch(workplan)!;
      expect(epoch.steps.flatMap((s) => s.requirements)).toEqual([]);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
