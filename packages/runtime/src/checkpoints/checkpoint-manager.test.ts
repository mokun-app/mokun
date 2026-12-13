import { writeFile, readFile, mkdir } from "node:fs/promises";
import { existsSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { CheckpointManager } from "./checkpoint-manager.js";
import { currentRunPreImageText } from "./checkpoint-previous-version.js";
import { makeTempDir } from "@mokun/core/test-support";
import { projectStatePath } from "../project-state/project-state-dir.js";

async function tmpRoot(): Promise<string> {
  return await makeTempDir("mokun-checkpoint-");
}

describe("CheckpointManager", () => {
  it("restores modified files and deletes created ones on rewind", async () => {
    const root = await tmpRoot();
    const existing = path.join(root, "src", "app.ts");
    await mkdir(path.dirname(existing), { recursive: true });
    await writeFile(existing, "original content", "utf8");

    const manager = new CheckpointManager(root);
    manager.beginRun("fix the app");

    // Agent modifies an existing file…
    manager.recordBeforeWrite("src/app.ts");
    await writeFile(existing, "agent broke this", "utf8");
    // …and creates a new one.
    const created = path.join(root, "src", "new-helper.ts");
    manager.recordBeforeWrite("src/new-helper.ts");
    await writeFile(created, "new file from agent", "utf8");

    const result = manager.rewindLast();
    expect(result).not.toBeNull();
    expect(result!.restored).toContain(path.join("src", "app.ts"));
    expect(result!.deleted).toContain(path.join("src", "new-helper.ts"));
    expect(await readFile(existing, "utf8")).toBe("original content");
    expect(existsSync(created)).toBe(false);
  });

  it("snapshots only the FIRST write per file per run (pre-image preserved)", async () => {
    const root = await tmpRoot();
    const file = path.join(root, "a.txt");
    await writeFile(file, "v0", "utf8");

    const manager = new CheckpointManager(root);
    manager.beginRun("multi-write run");
    manager.recordBeforeWrite("a.txt");
    await writeFile(file, "v1", "utf8");
    manager.recordBeforeWrite("a.txt"); // second write in same run
    await writeFile(file, "v2", "utf8");

    manager.rewindLast();
    expect(await readFile(file, "utf8")).toBe("v0");
  });

  it("consecutive rewinds step back through runs", async () => {
    const root = await tmpRoot();
    const file = path.join(root, "a.txt");
    await writeFile(file, "v0", "utf8");

    const manager = new CheckpointManager(root);
    manager.beginRun("run 1");
    manager.recordBeforeWrite("a.txt");
    await writeFile(file, "v1", "utf8");

    manager.beginRun("run 2");
    manager.recordBeforeWrite("a.txt");
    await writeFile(file, "v2", "utf8");

    expect(manager.listRuns()).toHaveLength(2);
    manager.rewindLast(); // undo run 2 → v1
    expect(await readFile(file, "utf8")).toBe("v1");
    manager.rewindLast(); // undo run 1 → v0
    expect(await readFile(file, "utf8")).toBe("v0");
    expect(manager.rewindLast()).toBeNull();
  });

  it("ignores paths outside the workspace", async () => {
    const root = await tmpRoot();
    const manager = new CheckpointManager(root);
    manager.beginRun("escape attempt");
    manager.recordBeforeWrite("../outside.txt");
    manager.recordBeforeWrite("/etc/hosts");
    expect(manager.listRuns()).toHaveLength(0);
  });

  it("auto-opens a run when a write happens without beginRun", async () => {
    const root = await tmpRoot();
    const file = path.join(root, "b.txt");
    await writeFile(file, "before", "utf8");

    const manager = new CheckpointManager(root);
    manager.recordBeforeWrite("b.txt");
    await writeFile(file, "after", "utf8");

    const result = manager.rewindLast();
    expect(result).not.toBeNull();
    expect(await readFile(file, "utf8")).toBe("before");
  });
});

describe("implicitly created parent directories", () => {
  it("removes the empty folders a create made, keeping pre-existing ones", async () => {
    const root = await tmpRoot();
    await mkdir(path.join(root, "src"), { recursive: true });
    const manager = new CheckpointManager(root);
    manager.beginRun("deep create");
    manager.recordBeforeWrite("src/features/auth/login.ts");
    manager.recordBeforeWrite("src/features/auth/logout.ts");
    await mkdir(path.join(root, "src", "features", "auth"), { recursive: true });
    await writeFile(path.join(root, "src", "features", "auth", "login.ts"), "a", "utf8");
    await writeFile(path.join(root, "src", "features", "auth", "logout.ts"), "b", "utf8");

    manager.rewindLast();
    expect(existsSync(path.join(root, "src", "features"))).toBe(false);
    expect(existsSync(path.join(root, "src"))).toBe(true);
  });

  it("keeps a created folder that now holds something the run does not own", async () => {
    const root = await tmpRoot();
    const manager = new CheckpointManager(root);
    const runId = manager.beginRun("create");
    manager.recordBeforeWrite("docs/notes/today.md");
    await mkdir(path.join(root, "docs", "notes"), { recursive: true });
    await writeFile(path.join(root, "docs", "notes", "today.md"), "agent", "utf8");
    await writeFile(path.join(root, "docs", "user.md"), "mine", "utf8");

    const result = manager.revertFile(runId, "docs/notes/today.md");
    expect(result).toMatchObject({ outcome: "deleted" });
    expect(existsSync(path.join(root, "docs", "notes"))).toBe(false);
    expect(await readFile(path.join(root, "docs", "user.md"), "utf8")).toBe("mine");
  });

  it("removes created parents on a model revert of the last transaction", async () => {
    const root = await tmpRoot();
    const manager = new CheckpointManager(root);
    const runId = manager.beginRun("create");
    manager.recordBeforeWrite("pkg/lib/index.ts");
    await mkdir(path.join(root, "pkg", "lib"), { recursive: true });
    await writeFile(path.join(root, "pkg", "lib", "index.ts"), "x", "utf8");
    manager.recordAfterWrite("pkg/lib/index.ts");

    const result = manager.revertCurrentTransaction({
      runId,
      lastTransaction: true,
      cause: "test"
    });
    expect(result.success).toBe(true);
    expect(existsSync(path.join(root, "pkg"))).toBe(false);
  });
});

describe("rewindTo (per-message restore)", () => {
  it("unwinds all runs at or after the target, including no-write newer runs", async () => {
    const root = await tmpRoot();
    const file = path.join(root, "a.txt");
    await writeFile(file, "v0", "utf8");

    const manager = new CheckpointManager(root);
    const target = manager.beginRun("message 1");
    manager.recordBeforeWrite("a.txt");
    await writeFile(file, "v1", "utf8");

    manager.beginRun("message 2");
    manager.recordBeforeWrite("a.txt");
    await writeFile(file, "v2", "utf8");

    const results = manager.rewindTo(target);
    expect(results.length).toBe(2);
    expect(await readFile(file, "utf8")).toBe("v0");
    expect(manager.listRuns()).toHaveLength(0);
  });

  it("leaves older runs untouched", async () => {
    const root = await tmpRoot();
    const file = path.join(root, "a.txt");
    await writeFile(file, "v0", "utf8");

    const manager = new CheckpointManager(root);
    manager.beginRun("older run");
    manager.recordBeforeWrite("a.txt");
    await writeFile(file, "v1", "utf8");

    await new Promise((resolve) => setTimeout(resolve, 5));
    const target = manager.beginRun("target run");
    manager.recordBeforeWrite("a.txt");
    await writeFile(file, "v2", "utf8");

    manager.rewindTo(target);
    // Only the target run undone — file back to v1, older run still rewindable.
    expect(await readFile(file, "utf8")).toBe("v1");
    expect(manager.listRuns()).toHaveLength(1);
  });
});

describe("revertFile — per-file undo", () => {
  it("restores one file and leaves the run's other files alone", async () => {
    const root = await tmpRoot();
    await writeFile(path.join(root, "keep.ts"), "original keep", "utf8");
    await writeFile(path.join(root, "undo.ts"), "original undo", "utf8");

    const manager = new CheckpointManager(root);
    const runId = manager.beginRun("edit two files");
    manager.recordBeforeWrite("keep.ts");
    await writeFile(path.join(root, "keep.ts"), "agent keep", "utf8");
    manager.recordBeforeWrite("undo.ts");
    await writeFile(path.join(root, "undo.ts"), "agent undo", "utf8");

    const result = manager.revertFile(runId, "undo.ts");
    expect("error" in result).toBe(false);
    if ("error" in result) return;
    expect(result.outcome).toBe("restored");
    expect(result.remainingFiles).toBe(1);

    expect(await readFile(path.join(root, "undo.ts"), "utf8")).toBe("original undo");
    // The accepted file must survive — this is the whole point vs rewindTo.
    expect(await readFile(path.join(root, "keep.ts"), "utf8")).toBe("agent keep");
  });

  it("deletes a file the run created", async () => {
    const root = await tmpRoot();
    const manager = new CheckpointManager(root);
    const runId = manager.beginRun("create file");
    manager.recordBeforeWrite("fresh.ts");
    await writeFile(path.join(root, "fresh.ts"), "brand new", "utf8");

    const result = manager.revertFile(runId, "fresh.ts");
    expect("error" in result).toBe(false);
    if ("error" in result) return;
    expect(result.outcome).toBe("deleted");
    expect(existsSync(path.join(root, "fresh.ts"))).toBe(false);
  });

  it("consumes the entry so a later full rewind does not re-apply it", async () => {
    const root = await tmpRoot();
    await writeFile(path.join(root, "a.ts"), "v0", "utf8");
    await writeFile(path.join(root, "b.ts"), "v0", "utf8");

    const manager = new CheckpointManager(root);
    const runId = manager.beginRun("run");
    manager.recordBeforeWrite("a.ts");
    await writeFile(path.join(root, "a.ts"), "v1", "utf8");
    manager.recordBeforeWrite("b.ts");
    await writeFile(path.join(root, "b.ts"), "v1", "utf8");

    manager.revertFile(runId, "a.ts");
    // Accept a.ts's reverted state, then hand-edit it before the full rewind.
    await writeFile(path.join(root, "a.ts"), "hand edited", "utf8");

    manager.rewindTo(runId);
    expect(await readFile(path.join(root, "b.ts"), "utf8")).toBe("v0");
    // a.ts was already settled — the rewind must not clobber the manual edit.
    expect(await readFile(path.join(root, "a.ts"), "utf8")).toBe("hand edited");
  });

  it("reports unknown runs and untouched paths instead of throwing", async () => {
    const root = await tmpRoot();
    const manager = new CheckpointManager(root);
    const runId = manager.beginRun("run");
    manager.recordBeforeWrite("a.ts");

    expect(manager.revertFile("run-does-not-exist", "a.ts")).toHaveProperty("error");
    expect(manager.revertFile(runId, "never-touched.ts")).toHaveProperty("error");
  });

  it("rewinds both ends of a move and a batch delete", async () => {
    const root = await tmpRoot();
    const from = path.join(root, "src", "old.ts");
    const to = path.join(root, "src", "new.ts");
    const extra = path.join(root, "src", "gone.ts");
    await mkdir(path.dirname(from), { recursive: true });
    await writeFile(from, "from-original", "utf8");
    await writeFile(extra, "delete-me", "utf8");

    const manager = new CheckpointManager(root);
    manager.beginRun("move and delete");
    manager.recordBeforeWrite("src/old.ts");
    manager.recordBeforeWrite("src/new.ts");
    manager.recordBeforeWrite("src/gone.ts");
    await writeFile(to, "moved", "utf8");
    await writeFile(from, "should not remain", "utf8");
    await writeFile(extra, "gone", "utf8");

    const result = manager.rewindLast();
    expect(result).not.toBeNull();
    expect(await readFile(from, "utf8")).toBe("from-original");
    expect(existsSync(to)).toBe(false);
    expect(await readFile(extra, "utf8")).toBe("delete-me");
  });
});

describe("revertCurrentTransaction — model-scoped atomic undo", () => {
  it("atomically restores modified files and removes files created in the active submit", async () => {
    const root = await tmpRoot();
    await writeFile(path.join(root, "a.ts"), "a0", "utf8");
    await writeFile(path.join(root, "b.ts"), "b0", "utf8");
    const manager = new CheckpointManager(root);
    const runId = manager.beginRun("agent edit");

    manager.recordBeforeWrite("a.ts");
    await writeFile(path.join(root, "a.ts"), "a1", "utf8");
    manager.recordBeforeWrite("b.ts");
    await writeFile(path.join(root, "b.ts"), "b1", "utf8");
    manager.recordBeforeWrite("created.ts");
    await writeFile(path.join(root, "created.ts"), "new", "utf8");
    manager.recordAfterWriteBatch(["a.ts", "b.ts", "created.ts"]);

    const result = manager.revertCurrentTransaction({
      runId,
      lastTransaction: true,
      cause: "bad refactor"
    });
    expect(result).toMatchObject({
      success: true,
      runId,
      restored: ["a.ts", "b.ts"],
      deleted: ["created.ts"],
      conflicts: []
    });
    expect(await readFile(path.join(root, "a.ts"), "utf8")).toBe("a0");
    expect(await readFile(path.join(root, "b.ts"), "utf8")).toBe("b0");
    expect(existsSync(path.join(root, "created.ts"))).toBe(false);
  });

  it("fails closed for an externally modified path and changes no requested file", async () => {
    const root = await tmpRoot();
    await writeFile(path.join(root, "a.ts"), "a0", "utf8");
    await writeFile(path.join(root, "b.ts"), "b0", "utf8");
    const manager = new CheckpointManager(root);
    manager.beginRun("agent edit");
    for (const [name, content] of [
      ["a.ts", "a1"],
      ["b.ts", "b1"]
    ] as const) {
      manager.recordBeforeWrite(name);
      await writeFile(path.join(root, name), content, "utf8");
      manager.recordAfterWrite(name);
    }
    await writeFile(path.join(root, "b.ts"), "user edit", "utf8");

    const result = manager.revertCurrentTransaction({ cause: "undo both" });
    expect(result.success).toBe(false);
    expect(result.conflicts).toEqual([
      "b.ts: current bytes differ from the agent-owned post-write state"
    ]);
    expect(await readFile(path.join(root, "a.ts"), "utf8")).toBe("a1");
    expect(await readFile(path.join(root, "b.ts"), "utf8")).toBe("user edit");
  });

  it("rejects old checkpoints, path escapes, and exhausted retry budgets", async () => {
    const root = await tmpRoot();
    await writeFile(path.join(root, "a.ts"), "a0", "utf8");
    const manager = new CheckpointManager(root);
    manager.beginRun("agent edit");
    manager.recordBeforeWrite("a.ts");
    await writeFile(path.join(root, "a.ts"), "a1", "utf8");
    manager.recordAfterWrite("a.ts");

    expect(manager.revertCurrentTransaction({ runId: "run-old", cause: "wrong" }).success).toBe(
      false
    );
    expect(
      manager.revertCurrentTransaction({ paths: ["../outside.ts"], cause: "escape" }).success
    ).toBe(false);
    expect(
      manager.revertCurrentTransaction({ paths: ["never-agent-owned.ts"], cause: "unknown" })
        .success
    ).toBe(false);
    const exhausted = manager.revertCurrentTransaction({ paths: ["a.ts"], cause: "again" });
    expect(exhausted).toMatchObject({ success: false, attemptsRemaining: 0 });
    expect(exhausted.error).toContain("budget exhausted");
    expect(await readFile(path.join(root, "a.ts"), "utf8")).toBe("a1");
  });

  it("keeps one finite revert budget when writes resume after a full revert", async () => {
    const root = await tmpRoot();
    const manager = new CheckpointManager(root);
    const runId = manager.beginRun("one submit");

    manager.recordBeforeWrite("first.ts");
    await writeFile(path.join(root, "first.ts"), "first", "utf8");
    manager.recordAfterWrite("first.ts");
    expect(manager.revertCurrentTransaction({ cause: "first undo" }).success).toBe(true);
    expect(manager.currentRunId()).toBe(runId);

    manager.recordBeforeWrite("second.ts");
    await writeFile(path.join(root, "second.ts"), "second", "utf8");
    manager.recordAfterWrite("second.ts");
    expect(manager.revertCurrentTransaction({ cause: "second undo" }).success).toBe(true);

    manager.recordBeforeWrite("third.ts");
    await writeFile(path.join(root, "third.ts"), "third", "utf8");
    manager.recordAfterWrite("third.ts");
    const exhausted = manager.revertCurrentTransaction({ cause: "third undo" });
    expect(exhausted).toMatchObject({ success: false, attemptsRemaining: 0 });
    expect(exhausted.error).toContain("budget exhausted");
    expect(await readFile(path.join(root, "third.ts"), "utf8")).toBe("third");
  });
});

describe("retarget — session switch onto another root", () => {
  it("closes the current run and records, lists and rewinds under the new root", async () => {
    const first = await tmpRoot();
    const second = await tmpRoot();
    await writeFile(path.join(first, "a.ts"), "first original", "utf8");
    await writeFile(path.join(second, "a.ts"), "second original", "utf8");

    const manager = new CheckpointManager(first);
    const firstRun = manager.beginRun("edit first");
    manager.recordBeforeWrite("a.ts");
    await writeFile(path.join(first, "a.ts"), "first edited", "utf8");
    manager.beginRun("left empty");

    manager.retarget(second);
    expect(manager.workspaceRoot).toBe(path.resolve(second));
    expect(manager.currentRunId()).toBeUndefined();
    expect(manager.listRuns()).toEqual([]);

    const secondRun = manager.beginRun("edit second");
    manager.recordBeforeWrite("a.ts");
    await writeFile(path.join(second, "a.ts"), "second edited", "utf8");
    expect(manager.listRuns().map((run) => run.runId)).toEqual([secondRun]);
    expect(manager.rewindLast()?.runId).toBe(secondRun);
    expect(await readFile(path.join(second, "a.ts"), "utf8")).toBe("second original");
    expect(await readFile(path.join(first, "a.ts"), "utf8")).toBe("first edited");

    // The first root keeps its own history (the empty run left no trace).
    manager.retarget(first);
    expect(manager.listRuns().map((run) => run.runId)).toEqual([firstRun]);
  });

  it("two conversations in one checkout list, rewind and prune only their own runs", async () => {
    const root = await tmpRoot();
    await writeFile(path.join(root, "a.ts"), "a original", "utf8");
    await writeFile(path.join(root, "b.ts"), "b original", "utf8");
    const chatA = new CheckpointManager(root, "chat-a");
    const chatB = new CheckpointManager(root, "chat-b");

    const runA = chatA.beginRun("edit a");
    chatA.recordBeforeWrite("a.ts");
    await writeFile(path.join(root, "a.ts"), "a edited", "utf8");
    const runB = chatB.beginRun("edit b");
    chatB.recordBeforeWrite("b.ts");
    await writeFile(path.join(root, "b.ts"), "b edited", "utf8");
    // B's newer run does not close A's open run (separate handles).
    expect(chatA.currentRunId()).toBe(runA);

    expect(chatA.listRuns().map((run) => run.runId)).toEqual([runA]);
    expect(chatB.listRuns().map((run) => run.runId)).toEqual([runB]);
    // A's undo restores A's file even though B wrote more recently.
    expect(chatA.rewindLast()?.runId).toBe(runA);
    expect(await readFile(path.join(root, "a.ts"), "utf8")).toBe("a original");
    expect(await readFile(path.join(root, "b.ts"), "utf8")).toBe("b edited");

    // Retention is per conversation: B's history survives A's churn.
    for (let i = 0; i < 25; i++) {
      chatA.beginRun(`a ${i}`);
      chatA.recordBeforeWrite("a.ts");
      await writeFile(path.join(root, "a.ts"), `a ${i}`, "utf8");
    }
    chatA.beginRun("close");
    expect(chatA.listRuns()).toHaveLength(20);
    expect(chatB.listRuns().map((run) => run.runId)).toEqual([runB]);
  });

  it("Files Changed Undo and file listing refuse another conversation's run", async () => {
    const root = await tmpRoot();
    await writeFile(path.join(root, "b.ts"), "b original", "utf8");
    const chatA = new CheckpointManager(root, "chat-a");
    const chatB = new CheckpointManager(root, "chat-b");
    const runB = chatB.beginRun("edit b");
    chatB.recordBeforeWrite("b.ts");
    await writeFile(path.join(root, "b.ts"), "b edited", "utf8");
    chatB.beginRun("close");

    expect(chatA.revertFile(runB, "b.ts")).toEqual({ error: `unknown checkpoint run: ${runB}` });
    expect(chatA.listRunFiles(runB)).toEqual([]);
    expect(await readFile(path.join(root, "b.ts"), "utf8")).toBe("b edited");
    expect(chatB.listRunFiles(runB).map((row) => row.relPath)).toEqual(["b.ts"]);
  });

  it("runs from before sessions were stamped stay visible to every conversation", async () => {
    const root = await tmpRoot();
    await writeFile(path.join(root, "a.ts"), "original", "utf8");
    const legacy = new CheckpointManager(root);
    const legacyRun = legacy.beginRun("legacy");
    legacy.recordBeforeWrite("a.ts");
    await writeFile(path.join(root, "a.ts"), "edited", "utf8");
    legacy.beginRun("close");

    expect(new CheckpointManager(root, "chat-a").listRuns().map((run) => run.runId)).toEqual([
      legacyRun
    ]);
  });

  it("reads a file's text from before this run's first change (currentRunPreImageText), and nothing for a new file", async () => {
    const root = await tmpRoot();
    const file = path.join(root, "page.html");
    await writeFile(file, "<p>v0</p>", "utf8");

    const manager = new CheckpointManager(root);
    manager.beginRun("refine");
    expect(currentRunPreImageText(manager, file)).toBeNull();
    manager.recordBeforeWrite("page.html");
    await writeFile(file, "<p>v1</p>", "utf8");
    manager.recordBeforeWrite("page.html");
    await writeFile(file, "<p>v2</p>", "utf8");
    manager.recordBeforeWrite("fresh.html");
    await writeFile(path.join(root, "fresh.html"), "<p>new</p>", "utf8");

    expect(currentRunPreImageText(manager, file)).toBe("<p>v0</p>");
    expect(currentRunPreImageText(manager, path.join(root, "fresh.html"))).toBeNull();
    manager.beginRun("next");
    expect(currentRunPreImageText(manager, file)).toBeNull();
  });
});

describe("checkpoint snapshot files", () => {
  const snapshotFiles = (root: string): string[] => {
    const dir = projectStatePath(root, "checkpoints");
    return readdirSync(dir, { recursive: true, encoding: "utf8" }).filter((name) =>
      /^run-[^/]+\/\d+-[^/]+$/.test(name)
    );
  };

  it("never stores a pre-image under an extension a test runner claims", async () => {
    const root = await tmpRoot();
    await writeFile(path.join(root, "a.txt"), "v0", "utf8");
    const manager = new CheckpointManager(root);
    manager.beginRun("snapshot name");
    manager.recordBeforeWrite("a.txt");

    const files = snapshotFiles(root);
    expect(files).toHaveLength(1);
    expect(files[0]).toMatch(/\.ckpt$/);
    expect(files.some((name) => name.endsWith(".snap"))).toBe(false);
  });

  it("keeps a deleted test file in trash under a name no test runner collects", async () => {
    const root = await tmpRoot();
    const file = path.join(root, "sum.test.ts");
    await writeFile(file, "test body", "utf8");
    const manager = new CheckpointManager(root);
    manager.beginRun("rm sum.test.ts");
    expect(manager.removeSubject("sum.test.ts").performed).toBe(true);

    const trashed = readdirSync(projectStatePath(root, "checkpoints"), {
      recursive: true,
      encoding: "utf8"
    }).filter((name) => /\/trash\/[^/]+$/.test(name));
    expect(trashed).toHaveLength(1);
    expect(trashed[0]).toMatch(/\.ckpt$/);
    expect(manager.rewindLast()?.errors).toEqual([]);
    expect(await readFile(file, "utf8")).toBe("test body");
  });

  it("still restores a run whose manifest names a legacy .snap pre-image", async () => {
    const root = await tmpRoot();
    const file = path.join(root, "a.txt");
    await writeFile(file, "v0", "utf8");
    const manager = new CheckpointManager(root);
    manager.beginRun("legacy snapshot");
    manager.recordBeforeWrite("a.txt");
    await writeFile(file, "v1", "utf8");

    const runsDir = projectStatePath(root, "checkpoints");
    const runId = manager.currentRunId()!;
    const runDir = path.join(runsDir, runId);
    const manifestPath = path.join(runDir, "manifest.json");
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as {
      files: { snapshot?: string }[];
    };
    const current = manifest.files[0]!.snapshot!;
    const legacy = current.replace(/\.ckpt$/, ".snap");
    renameSync(path.join(runDir, current), path.join(runDir, legacy));
    manifest.files[0]!.snapshot = legacy;
    writeFileSync(manifestPath, JSON.stringify(manifest), "utf8");

    const reloaded = new CheckpointManager(root);
    expect(reloaded.revertFile(runId, "a.txt")).not.toHaveProperty("error");
    expect(await readFile(file, "utf8")).toBe("v0");
  });
});
