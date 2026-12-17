import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { activeWorkplanEpoch, loadWorkplan, saveWorkplan, upsertWorkplanEpoch } from "./store.js";
import { ensureWorkplanForSubmit } from "./migrate.js";
import { makeTempDir } from "@mokun/core/test-support";

/** Single-conversation plan location (the pre-session path). */
const scopeOf = (workspaceRoot: string) => ({ workspaceRoot, sessionId: "" });

describe("ensureWorkplanForSubmit", () => {
  it("opens an epoch from the request and leaves old plan files untouched", async () => {
    const root = await makeTempDir("mokun-workplan-");
    await mkdir(path.join(root, ".mokun"));
    const planFile = path.join(root, ".mokun", "slice-plan.json");
    const body = JSON.stringify({
      activeIndex: 0,
      slices: [{ id: "verify", title: "Verify", allowedPatterns: [], acceptanceChecks: [] }]
    });
    await writeFile(planFile, body);
    try {
      const workplan = await ensureWorkplanForSubmit(scopeOf(root), "Implement the application.");
      const epoch = activeWorkplanEpoch(workplan)!;
      expect(epoch.goal).toBe("Implement the application.");
      expect(epoch.steps.map((step) => step.id)).not.toContain("verify");
      expect((await loadWorkplan(scopeOf(root)))?.activeEpochId).toBe(epoch.id);
      expect(await readFile(planFile, "utf8")).toBe(body);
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
