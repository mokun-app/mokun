import { execFileSync, execSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync
} from "node:fs";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import type { ProviderToolCall } from "../provider/openai-compatible-gateway.js";
import {
  getShellManager,
  killAllShellTasksForWorkspace
} from "../tools/definitions/handlers/shell/shell-task-manager.js";
import { handleShellTool } from "../tools/definitions/handlers/shell-tool-handlers.js";
import {
  finalizeShellGovernance,
  prepareShellGovernance
} from "../tools/shell/shell-governance.js";
import {
  noteSessionFileWrite,
  registerActiveSessionWriteScope,
  resetSessionWriteConflictRegistryForTests
} from "../tools/workspace-write/session-write-conflict.js";
import { CheckpointManager } from "./checkpoint-manager.js";
import { beginShellGhost, settleShellGhost } from "./shell-ghost-checkpoint.js";

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) killAllShellTasksForWorkspace(root);
});

function git(root: string, ...args: string[]): string {
  return execFileSync("git", args, {
    cwd: root,
    encoding: "utf8",
    // Optional locks off: our own `git status` must not refresh the index it compares.
    env: {
      ...process.env,
      GIT_OPTIONAL_LOCKS: "0",
      GIT_AUTHOR_NAME: "t",
      GIT_AUTHOR_EMAIL: "t@t",
      GIT_COMMITTER_NAME: "t",
      GIT_COMMITTER_EMAIL: "t@t"
    }
  });
}

function sh(root: string, command: string): void {
  execSync(command, { cwd: root, shell: "/bin/sh", stdio: "ignore" });
}

function freshRoot(): string {
  const root = makeTempDirSync("mokun-shell-ghost-");
  roots.push(root);
  return root;
}

function gitRepo(): string {
  const root = freshRoot();
  git(root, "init", "-q");
  writeFileSync(path.join(root, "app.txt"), "original\n");
  writeFileSync(path.join(root, "keep.txt"), "keep\n");
  writeFileSync(path.join(root, ".gitignore"), "ignored/\n.mokun/\n");
  git(root, "add", "-A");
  git(root, "commit", "-q", "-m", "init");
  return root;
}

/** The user's repository as git sees it: status, HEAD, raw index bytes, refs, stash. */
function userRepoState(root: string): string {
  return [
    git(root, "status", "--porcelain=v1", "--untracked-files=all"),
    git(root, "rev-parse", "HEAD"),
    readFileSync(path.join(root, ".git", "index")).toString("base64"),
    git(root, "for-each-ref"),
    git(root, "stash", "list")
  ].join("\n--\n");
}

async function runShell(manager: CheckpointManager, root: string, command: string) {
  const capture = await beginShellGhost(root);
  if (!capture.ok) throw new Error(capture.reason);
  sh(root, command);
  return settleShellGhost(capture.ghost, manager);
}

function call(name: string, args: Record<string, unknown>): ProviderToolCall {
  return { id: `c-${name}`, type: "function", function: { name, arguments: JSON.stringify(args) } };
}

describe("shell ghost snapshots → checkpoint run", () => {
  it("records `sed -i` on a tracked file and rewind restores it; the user's repo is untouched", async () => {
    const root = gitRepo();
    // A dirty user index: staged + unstaged work must survive verbatim.
    writeFileSync(path.join(root, "keep.txt"), "staged\n");
    git(root, "add", "keep.txt");
    writeFileSync(path.join(root, "keep.txt"), "staged then edited\n");
    const before = userRepoState(root);

    const manager = new CheckpointManager(root);
    manager.beginRun("edit via shell");
    const settled = await runShell(
      manager,
      root,
      "sed -i.bak 's/original/changed/' app.txt && rm app.txt.bak"
    );
    expect(readFileSync(path.join(root, "app.txt"), "utf8")).toBe("changed\n");
    expect(settled.note).toMatch(
      /changed 1 workspace file; recorded in Files Changed and undoable/
    );
    const runId = manager.currentRunId()!;
    expect(manager.listRunFiles(runId)).toEqual([
      { relPath: "app.txt", existed: true, restorable: true }
    ]);

    const rewound = manager.rewindLast()!;
    expect(rewound.restored).toEqual(["app.txt"]);
    expect(rewound.shellRan).toBe(false);
    expect(readFileSync(path.join(root, "app.txt"), "utf8")).toBe("original\n");
    expect(userRepoState(root)).toBe(before);
  });

  it("records created and deleted files; Undo removes the creation and brings the deletion back", async () => {
    const root = gitRepo();
    writeFileSync(path.join(root, "notes.md"), "untracked notes\n");
    mkdirSync(path.join(root, "ignored"));
    writeFileSync(path.join(root, "ignored", "cache.bin"), "x");
    const manager = new CheckpointManager(root);
    manager.beginRun("shell churn");
    await runShell(
      manager,
      root,
      "rm keep.txt notes.md && mkdir -p gen && echo made > gen/out.ts && echo y > ignored/cache.bin"
    );
    const runId = manager.currentRunId()!;
    const rows = manager.listRunFiles(runId);
    expect(rows.map((row) => [row.relPath, row.existed, row.restorable]).sort()).toEqual([
      [path.join("gen", "out.ts"), false, true],
      ["keep.txt", true, true],
      ["notes.md", true, true]
    ]);
    expect("error" in manager.revertFile(runId, "notes.md")).toBe(false);
    expect(readFileSync(path.join(root, "notes.md"), "utf8")).toBe("untracked notes\n");
    manager.rewindLast();
    expect(readFileSync(path.join(root, "keep.txt"), "utf8")).toBe("keep\n");
    expect(existsSync(path.join(root, "gen", "out.ts"))).toBe(false);
  });

  it("keeps a single entry when a tool write and a shell write touch the same path", async () => {
    const root = gitRepo();
    const manager = new CheckpointManager(root);
    manager.beginRun("tool then shell");
    manager.recordBeforeWrite("app.txt");
    writeFileSync(path.join(root, "app.txt"), "tool edit\n");
    const settled = await runShell(manager, root, "echo shell >> app.txt");
    expect(settled.note).toMatch(/undoable/);
    const runId = manager.currentRunId()!;
    expect(manager.listRunFiles(runId)).toHaveLength(1);
    manager.rewindLast();
    expect(readFileSync(path.join(root, "app.txt"), "utf8")).toBe("original\n");
  });

  it("works outside git (standalone snapshot) and preserves the exec bit", async () => {
    const root = freshRoot();
    writeFileSync(path.join(root, "run.sh"), "#!/bin/sh\necho hi\n", { mode: 0o755 });
    mkdirSync(path.join(root, "node_modules", "dep"), { recursive: true });
    writeFileSync(path.join(root, "node_modules", "dep", "index.js"), "dep");
    const manager = new CheckpointManager(root);
    manager.beginRun("standalone");
    await runShell(
      manager,
      root,
      "echo broken > run.sh && echo new > fresh.txt && echo z > node_modules/dep/index.js"
    );
    const runId = manager.currentRunId()!;
    expect(
      manager
        .listRunFiles(runId)
        .map((row) => row.relPath)
        .sort()
    ).toEqual(["fresh.txt", "run.sh"]);
    manager.rewindLast();
    expect(readFileSync(path.join(root, "run.sh"), "utf8")).toBe("#!/bin/sh\necho hi\n");
    expect(statSync(path.join(root, "run.sh")).mode & 0o111).not.toBe(0);
    expect(existsSync(path.join(root, "fresh.txt"))).toBe(false);
    expect(existsSync(path.join(root, ".git"))).toBe(false);
  });

  it("reports changes beyond the snapshot budget honestly as not restorable", async () => {
    const root = freshRoot();
    writeFileSync(path.join(root, "small.txt"), "s\n");
    writeFileSync(path.join(root, "big.txt"), "b".repeat(4096));
    const manager = new CheckpointManager(root);
    manager.beginRun("budget");
    const capture = await beginShellGhost(root, { entries: 10, bytes: 1 << 20, fileBytes: 1024 });
    if (!capture.ok) throw new Error(capture.reason);
    sh(root, "echo changed > big.txt && echo changed > small.txt");
    const settled = await settleShellGhost(capture.ghost, manager);
    expect(settled.note).toMatch(/1 undoable, 1 NOT restorable/);
    const rows = manager.listRunFiles(manager.currentRunId()!);
    expect(rows.find((row) => row.relPath === "big.txt")?.restorable).toBe(false);
    expect(rows.find((row) => row.relPath === "small.txt")?.restorable).toBe(true);
    // The run warns on rewind: not everything the shell did comes back.
    expect(manager.rewindLast()?.shellRan).toBe(true);
    expect(readFileSync(path.join(root, "small.txt"), "utf8")).toBe("s\n");
  });

  it("skips the snapshot for a provably read-only command", async () => {
    const root = gitRepo();
    const context = await prepareShellGovernance({
      workspaceRoot: root,
      toolCall: call("shell_exec", {
        command: "ls -la && git status && cat app.txt | grep orig 2>/dev/null"
      })
    });
    expect(context.ghost).toBeUndefined();
    expect(context.mutationCovered).toBe(true);
    expect(existsSync(path.join(root, ".mokun"))).toBe(false);
    const mutating = await prepareShellGovernance({
      workspaceRoot: root,
      toolCall: call("shell_exec", { command: "ls > listing.txt" })
    });
    expect(mutating.ghost).toBeDefined();
  });

  it("records a background task's changes when it settles, not when it is collected", async () => {
    const root = gitRepo();
    const manager = new CheckpointManager(root);
    manager.beginRun("background");
    const toolCall = call("shell_start", { command: "sleep 0.2; echo bg > app.txt" });
    const context = await prepareShellGovernance({
      workspaceRoot: root,
      toolCall,
      checkpointSink: manager
    });
    expect(context.mutationCovered).toBe(true);
    const task = getShellManager(root).start("sleep 0.2; echo bg > app.txt", 30_000);
    await finalizeShellGovernance({
      workspaceRoot: root,
      toolCall,
      context,
      output: JSON.stringify({ success: true, task_id: task.id, status: "running" })
    });
    const deadline = Date.now() + 15_000;
    while (!getShellManager(root).get(task.id)?.checkpointNote && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    expect(getShellManager(root).get(task.id)?.checkpointNote).toMatch(/undoable/);
    expect(manager.listRunFiles(manager.currentRunId()!)).toEqual([
      { relPath: "app.txt", existed: true, restorable: true }
    ]);
    manager.rewindLast();
    expect(readFileSync(path.join(root, "app.txt"), "utf8")).toBe("original\n");
  });

  it("does not credit a long-lived shell with tool writes made while it ran", async () => {
    const root = gitRepo();
    const manager = new CheckpointManager(root);
    manager.beginRun("dev server");
    const capture = await beginShellGhost(root);
    if (!capture.ok) throw new Error(capture.reason);
    // The model edits, creates and deletes files with tools while the shell runs.
    manager.recordBeforeWrite("app.txt");
    writeFileSync(path.join(root, "app.txt"), "tool edit\n");
    manager.recordAfterWrite("app.txt");
    writeFileSync(path.join(root, "made.txt"), "tool created\n");
    manager.recordAfterWrite("made.txt");
    manager.recordBeforeWrite("keep.txt");
    rmSync(path.join(root, "keep.txt"));
    manager.recordAfterWrite("keep.txt");
    const settled = await settleShellGhost(capture.ghost, manager);
    expect(settled.touched).toEqual([]);
    expect(settled.deleted).toEqual([]);
    expect(settled.note).toBeUndefined();
  });

  it("still attributes a file the shell itself writes, also over a tool-written one", async () => {
    const root = gitRepo();
    const manager = new CheckpointManager(root);
    manager.beginRun("codegen watcher");
    const capture = await beginShellGhost(root);
    if (!capture.ok) throw new Error(capture.reason);
    writeFileSync(path.join(root, "app.txt"), "tool edit\n");
    manager.recordAfterWrite("app.txt");
    writeFileSync(path.join(root, "made.txt"), "tool created\n");
    manager.recordAfterWrite("made.txt");
    // The watcher regenerates one tool-written file and emits a fresh one.
    writeFileSync(path.join(root, "app.txt"), "regenerated by watcher, longer\n");
    mkdirSync(path.join(root, "gen"), { recursive: true });
    writeFileSync(path.join(root, "gen", "out.ts"), "export {};\n");
    const settled = await settleShellGhost(capture.ghost, manager);
    expect(settled.touched.map((abs) => path.relative(realpathSync(root), abs)).sort()).toEqual([
      "app.txt",
      path.join("gen", "out.ts")
    ]);
    expect(settled.note).toMatch(/changed 2 workspace files/);
  });

  it("reports in the foreground result how many files changed", async () => {
    const root = gitRepo();
    const manager = new CheckpointManager(root);
    manager.beginRun("foreground");
    const toolCall = call("shell_exec", { command: "echo x > a.txt" });
    const context = await prepareShellGovernance({
      workspaceRoot: root,
      toolCall,
      checkpointSink: manager
    });
    sh(root, "echo x > a.txt");
    const output = await finalizeShellGovernance({
      workspaceRoot: root,
      toolCall,
      context,
      output: "(exit 0: no output)"
    });
    expect(output).toContain(
      "[checkpoint] This command changed 1 workspace file; recorded in Files Changed and undoable"
    );
    expect(output).toContain('"touched":["a.txt"]');
    rmSync(path.join(root, "a.txt"));
  });

  it("runs shell-authored writes the old text classifier refused; the ghost records them and rewind restores them", async () => {
    const root = gitRepo();
    const manager = new CheckpointManager(root);
    manager.beginRun("authoring through the shell");
    const commands = [
      "echo hi > a.txt",
      "cat > b.txt <<'EOF'\nbody\nEOF",
      "printf x | tee c.txt",
      "sed -i.bak 's/original/changed/' app.txt && rm app.txt.bak",
      "busybox echo hi > d.txt",
      "sleep 1 && echo done > e.txt"
    ];
    for (const command of commands) {
      const toolCall = call("shell_exec", { command });
      const context = await prepareShellGovernance({
        workspaceRoot: root,
        toolCall,
        checkpointSink: manager
      });
      const raw = await handleShellTool("shell_exec", root, { command });
      const output = await finalizeShellGovernance({
        workspaceRoot: root,
        toolCall,
        context,
        output: raw ?? ""
      });
      expect(output, command).not.toContain("[BLOCKED");
      expect(output, command).toContain("[checkpoint] This command changed");
    }
    expect(readFileSync(path.join(root, "app.txt"), "utf8")).toBe("changed\n");
    const rows = manager.listRunFiles(manager.currentRunId()!);
    expect(rows.map((row) => row.relPath).sort()).toEqual([
      "a.txt",
      "app.txt",
      "b.txt",
      "c.txt",
      "d.txt",
      "e.txt"
    ]);
    expect(rows.every((row) => row.restorable)).toBe(true);
    manager.rewindLast();
    expect(readFileSync(path.join(root, "app.txt"), "utf8")).toBe("original\n");
    for (const created of ["a.txt", "b.txt", "c.txt", "d.txt", "e.txt"]) {
      expect(existsSync(path.join(root, created)), created).toBe(false);
    }
  });

  it("says in the result that the changes cannot be undone when no snapshot could be taken", async () => {
    const root = gitRepo();
    const toolCall = call("shell_exec", { command: "echo hi > a.txt" });
    const output = await finalizeShellGovernance({
      workspaceRoot: root,
      toolCall,
      context: { unavailable: "snapshot failed" },
      output: "(exit 0)"
    });
    expect(output).toContain("not snapshotted");
    expect(output).toContain("cannot be undone");
  });

  it("leaves another session's tool writes out of this command's effects and checkpoint", async () => {
    resetSessionWriteConflictRegistryForTests();
    const root = freshRoot();
    writeFileSync(path.join(root, "mine.txt"), "m\n");
    writeFileSync(path.join(root, "theirs.txt"), "t\n");
    for (const sessionId of ["session-a", "session-b"]) {
      registerActiveSessionWriteScope({ sessionId, repoRoot: root, effectiveRoot: root });
    }
    const manager = new CheckpointManager(root);
    manager.beginRun("a");
    const context = await prepareShellGovernance({
      workspaceRoot: root,
      toolCall: call("shell_exec", { command: "echo shell > mine.txt" }),
      checkpointSink: manager,
      sessionWrites: { sessionId: "session-a", repoRoot: root }
    });
    sh(root, "echo shell > mine.txt");
    // Session B's tool write lands inside A's command window.
    writeFileSync(path.join(root, "theirs.txt"), "from b\n");
    noteSessionFileWrite({
      sessionId: "session-b",
      repoRoot: root,
      effectiveRoot: root,
      filePath: "theirs.txt"
    });
    const output = await finalizeShellGovernance({
      workspaceRoot: root,
      toolCall: call("shell_exec", { command: "echo shell > mine.txt" }),
      context,
      output: "ok"
    });
    expect(output).toContain("mine.txt");
    expect(output).not.toContain("theirs.txt");
    expect(output).toContain("changed 1 workspace file;");
    const files = manager.listRunFiles(manager.currentRunId()!).map((row) => row.relPath);
    expect(files).toEqual(["mine.txt"]);
    resetSessionWriteConflictRegistryForTests();
  });

  it("leaves out a file another session's shell wrote and settled during this command", async () => {
    resetSessionWriteConflictRegistryForTests();
    const root = freshRoot();
    writeFileSync(path.join(root, "theirs.txt"), "t\n");
    for (const sessionId of ["session-a", "session-b"]) {
      registerActiveSessionWriteScope({ sessionId, repoRoot: root, effectiveRoot: root });
    }
    const prepare = (sessionId: string, command: string) =>
      prepareShellGovernance({
        workspaceRoot: root,
        toolCall: call("shell_exec", { command }),
        sessionWrites: { sessionId, repoRoot: root }
      });
    // A starts a long typecheck; B formats a file with the shell and is done first.
    const longRun = await prepare("session-a", "npm run typecheck");
    const format = await prepare("session-b", "prettier --write theirs.txt");
    sh(root, "echo formatted > theirs.txt");
    const finalize = (sessionId: string, command: string, context: typeof longRun) =>
      finalizeShellGovernance({
        workspaceRoot: root,
        toolCall: call("shell_exec", { command }),
        context,
        output: "ok"
      });
    expect(await finalize("session-b", "prettier --write theirs.txt", format)).toContain(
      "theirs.txt"
    );
    expect(await finalize("session-a", "npm run typecheck", longRun)).not.toContain("theirs.txt");
    resetSessionWriteConflictRegistryForTests();
  });
});
