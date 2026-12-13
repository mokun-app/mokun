import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { makeTempDir } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { CheckpointManager } from "./checkpoint-manager.js";

async function pageIn(root: string, content: string): Promise<{ abs: string; rel: string }> {
  const rel = "page.html";
  const abs = path.join(root, rel);
  await writeFile(abs, content, "utf8");
  return { abs, rel };
}

describe("user changes in the checkpoint plane", () => {
  it("keeps the agent's newer work restorable when the user writes during its run", async () => {
    const root = await makeTempDir("mokun-user-runs-");
    const page = await pageIn(root, "original");
    const manager = new CheckpointManager(root, "chat-a");

    manager.beginRun("make the page");
    manager.recordBeforeWrite(page.rel);
    await writeFile(page.abs, "agent draft", "utf8");

    manager.recordUserWrite(page.rel, { label: "Restore", duringRun: true });
    await writeFile(page.abs, "an old version", "utf8");

    expect(manager.listRuns().map((run) => run.label)).toEqual(["Restore", "make the page"]);
    const versions = manager.fileVersions(page.abs);
    expect(await readFile(versions[0]!.snapshotPath!, "utf8")).toBe("agent draft");
    expect(await readFile(versions[1]!.snapshotPath!, "utf8")).toBe("original");

    manager.rewindLast();
    expect(await readFile(page.abs, "utf8")).toBe("agent draft");
    manager.rewindLast();
    expect(await readFile(page.abs, "utf8")).toBe("original");
  });

  it("does not reuse a snapshot the agent's run already holds when the user writes between turns", async () => {
    const root = await makeTempDir("mokun-user-runs-");
    const page = await pageIn(root, "original");
    const manager = new CheckpointManager(root, "chat-a");
    manager.beginRun("agent");
    manager.recordBeforeWrite(page.rel);
    await writeFile(page.abs, "agent version", "utf8");

    manager.recordUserWrite(page.rel, { label: "Edit", duringRun: false });
    await writeFile(page.abs, "user version", "utf8");

    manager.rewindLast();
    expect(await readFile(page.abs, "utf8")).toBe("agent version");
  });

  it("lets a series of edits of one page share a single run", async () => {
    const root = await makeTempDir("mokun-user-runs-");
    const page = await pageIn(root, "v0");
    const manager = new CheckpointManager(root, "chat-a");
    manager.beginRun("agent");
    manager.recordBeforeWrite(page.rel);
    await writeFile(page.abs, "v1", "utf8");

    for (let n = 2; n <= 30; n += 1) {
      manager.recordUserWrite(page.rel, {
        label: "Edit",
        coalesceKey: "edit:page",
        duringRun: false
      });
      await writeFile(page.abs, `v${n}`, "utf8");
    }
    expect(manager.listRuns().map((run) => run.label)).toEqual(["Edit", "agent"]);
    manager.rewindLast();
    expect(await readFile(page.abs, "utf8")).toBe("v1");
  });

  it("starts a new run for a restore and after the agent ran in between", async () => {
    const root = await makeTempDir("mokun-user-runs-");
    const page = await pageIn(root, "v0");
    const manager = new CheckpointManager(root, "chat-a");
    const edit = { label: "Edit", coalesceKey: "edit:page", duringRun: false };

    manager.recordUserWrite(page.rel, edit);
    await writeFile(page.abs, "v1", "utf8");
    manager.recordUserWrite(page.rel, { label: "Restore", duringRun: false });
    await writeFile(page.abs, "v0", "utf8");
    manager.recordUserWrite(page.rel, edit);
    await writeFile(page.abs, "v2", "utf8");
    expect(manager.listRuns()).toHaveLength(3);

    manager.beginRun("agent");
    manager.recordBeforeWrite(page.rel);
    await writeFile(page.abs, "agent", "utf8");
    manager.recordUserWrite(page.rel, edit);
    await writeFile(page.abs, "v3", "utf8");
    expect(manager.listRuns()).toHaveLength(5);
  });

  it("reports an untracked path instead of throwing", async () => {
    const root = await makeTempDir("mokun-user-runs-");
    const manager = new CheckpointManager(root, "chat-a");
    const coverage = manager.recordUserWrite("../outside.html", { label: "x", duringRun: true });
    expect(coverage.status).not.toBe("captured");
  });

  describe("when the agent wrote after the user's change", () => {
    /** The agent writes, the user edits beside its run, the agent writes again. */
    async function interleaved() {
      const root = await makeTempDir("mokun-user-runs-");
      const page = await pageIn(root, "P0");
      const manager = new CheckpointManager(root, "chat-a");
      const edit = { label: "Edit", coalesceKey: "edit:page", duringRun: true };
      manager.beginRun("agent");
      manager.recordBeforeWrite(page.rel);
      await writeFile(page.abs, "P1 agent", "utf8");
      manager.recordUserWrite(page.rel, { ...edit, writes: "P1 agent + user" });
      await writeFile(page.abs, "P1 agent + user", "utf8");
      manager.recordBeforeWrite(page.rel);
      await writeFile(page.abs, "P2 agent", "utf8");
      return { page, manager, edit, side: manager.listRuns()[0]! };
    }

    it("refuses to undo the user's change and keeps the agent's newer write", async () => {
      const { page, manager, side } = await interleaved();
      expect(side.label).toBe("Edit");
      const refused = manager.revertFile(side.runId, page.rel);
      expect(refused).toMatchObject({
        error: expect.stringContaining("discard the newer version")
      });
      expect(await readFile(page.abs, "utf8")).toBe("P2 agent");
      expect(manager.listRuns().map((run) => run.label)).toEqual(["Edit", "agent"]);
    });

    it("consumes the user's change on rewind without touching the file, then rewinds the agent", async () => {
      const { page, manager } = await interleaved();
      const first = manager.rewindLast();
      expect(first).toMatchObject({ label: "Edit", restored: [], deleted: [], errors: [] });
      expect(await readFile(page.abs, "utf8")).toBe("P2 agent");
      manager.rewindLast();
      expect(await readFile(page.abs, "utf8")).toBe("P0");
    });

    it("undoes the user's change while nothing replaced it", async () => {
      const root = await makeTempDir("mokun-user-runs-");
      const page = await pageIn(root, "P0");
      const manager = new CheckpointManager(root, "chat-a");
      manager.beginRun("agent");
      manager.recordBeforeWrite(page.rel);
      await writeFile(page.abs, "P1 agent", "utf8");
      manager.recordUserWrite(page.rel, { label: "Edit", duringRun: true, writes: "user" });
      await writeFile(page.abs, "user", "utf8");
      const side = manager.listRuns()[0]!;
      expect(manager.revertFile(side.runId, page.rel)).toMatchObject({ outcome: "restored" });
      expect(await readFile(page.abs, "utf8")).toBe("P1 agent");
    });

    it("gives a later edit a run of its own instead of joining one the agent's write outdated", async () => {
      const { page, manager, edit } = await interleaved();
      manager.recordUserWrite(page.rel, { ...edit, writes: "P2 agent + user" });
      await writeFile(page.abs, "P2 agent + user", "utf8");
      const [latest, older] = manager.listRuns();
      expect(manager.listRuns().map((run) => run.label)).toEqual(["Edit", "Edit", "agent"]);
      expect(manager.revertFile(latest!.runId, page.rel)).toMatchObject({ outcome: "restored" });
      expect(await readFile(page.abs, "utf8")).toBe("P2 agent");
      expect(manager.revertFile(older!.runId, page.rel)).toMatchObject({
        error: expect.any(String)
      });
    });
  });
});
