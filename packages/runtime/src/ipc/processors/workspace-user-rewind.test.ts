import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { beforeEach, describe, expect, it } from "vitest";

import { AgentStore } from "../../agent/store/agent-store.js";
import { CheckpointManager } from "../../checkpoints/checkpoint-manager.js";
import { recentCheckpointWrites } from "../../checkpoints/checkpoint-recent-writes.js";
import {
  getShellManager,
  killAllShellTasksForWorkspace
} from "../../tools/shell/shell-task-registry.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import { handleCanvasAction } from "./canvas-processor.js";
import { handleGenerationAction } from "./generation-processor.js";
import { handleWorkspaceExplorerAction } from "./workspace-explorer-processor.js";
import { writeWorkspaceFileAction } from "./workspace-inspector-actions.js";

let root = "";
let manager: CheckpointManager;
let generating = false;

const at = (rel: string) => path.join(root, rel);
const read = (rel: string) => readFileSync(at(rel), "utf8");

function deps(): IpcServerDeps {
  return {
    workspaceRoot: root,
    checkpointManager: manager,
    store: { getState: () => ({ generating }) }
  } as unknown as IpcServerDeps;
}

async function explorer(op: string, filePath: string, extra: Record<string, string> = {}) {
  const action = await handleWorkspaceExplorerAction(deps(), "workspaceFileOperation", {
    op,
    path: filePath,
    ...extra
  });
  const result = (action as { result: { success: boolean; runId?: string; error?: string } })
    .result;
  expect(result.error).toBeUndefined();
  return result;
}

async function save(filePath: string, content: string): Promise<void> {
  const result = await writeWorkspaceFileAction(deps(), { path: filePath, content });
  expect(result.success).toBe(true);
}

function agentWrite(rel: string, content: string): void {
  manager.recordBeforeWrite(rel);
  writeFileSync(at(rel), content);
  manager.recordAfterWrite(rel);
}

beforeEach(() => {
  root = makeTempDirSync("mokun-user-rewind-");
  manager = new CheckpointManager(root, "chat-1");
  generating = false;
  writeFileSync(at("mine.txt"), "before");
  writeFileSync(at("shared.txt"), "original");
  writeFileSync(at("old.txt"), "keep me");
});

describe("rewinding an agent run after the user worked on", () => {
  it("reverts the agent's changes and leaves the user's alone", async () => {
    const run = manager.beginRun("fix the bug");
    agentWrite("agent.txt", "by agent");
    agentWrite("shared.txt", "agent version");

    await explorer("createFile", "notes.md", { content: "my notes" });
    await save("mine.txt", "after: hours of work");
    await save("shared.txt", "my version");
    await explorer("delete", "old.txt");

    expect(manager.listRunFiles(run).map((row) => row.relPath)).toEqual([
      "agent.txt",
      "shared.txt"
    ]);
    manager.rewindTo(run);

    expect(existsSync(at("agent.txt"))).toBe(false);
    expect(read("notes.md")).toBe("my notes");
    expect(read("mine.txt")).toBe("after: hours of work");
    expect(read("shared.txt")).toBe("my version");
    expect(existsSync(at("old.txt"))).toBe(false);
  });

  it("keeps a renamed file at its new name", async () => {
    const run = manager.beginRun("edit");
    agentWrite("shared.txt", "agent version");
    await explorer("rename", "shared.txt", { newPath: "renamed.txt" });

    manager.rewindTo(run);

    expect(existsSync(at("shared.txt"))).toBe(false);
    expect(read("renamed.txt")).toBe("agent version");
  });

  it.each([
    { name: "file", from: "shared.txt", to: "renamed.txt", edited: "renamed.txt" },
    { name: "folder", from: "docs", to: "notes", edited: "notes/idea.md" }
  ])(
    "reverts what the agent wrote under the new name of a renamed $name",
    async ({ from, to, edited }) => {
      if (from === "docs") {
        await explorer("createFolder", "docs");
        await save("docs/idea.md", "original");
      }
      const run = manager.beginRun("agent");
      generating = true;
      await explorer("rename", from, { newPath: to });
      agentWrite(edited, "agent version");
      generating = false;

      const [result] = manager.rewindTo(run);

      expect(result!.errors).toEqual([]);
      expect(read(edited)).toBe("original");
      expect(existsSync(at(from))).toBe(false);
    }
  );

  it("keeps what the user saved while the agent was running", async () => {
    const run = manager.beginRun("long task");
    agentWrite("agent.txt", "by agent");
    generating = true;
    await save("mine.txt", "typed during the run");

    manager.rewindTo(run);

    expect(existsSync(at("agent.txt"))).toBe(false);
    expect(read("mine.txt")).toBe("typed during the run");
  });

  it("still restores a file the agent wrote over the user's save", async () => {
    manager.beginRun("first");
    agentWrite("agent.txt", "one");
    await save("mine.txt", "user text");
    const second = manager.beginRun("second");
    agentWrite("mine.txt", "agent text");

    manager.rewindTo(second);

    expect(read("mine.txt")).toBe("user text");
  });

  it("does not let a later agent write join the user's change", async () => {
    await save("mine.txt", "user text");
    agentWrite("agent.txt", "background work");

    const [latest] = manager.listRuns();
    expect(manager.listRunFiles(latest!.runId).map((row) => row.relPath)).toEqual(["agent.txt"]);
  });
});

describe("a file the user changed after the agent", () => {
  it.each([
    { name: "rewrote", file: "shared.txt", before: "original" },
    { name: "created", file: "scaffold.txt", before: null }
  ])("is reported and stays restorable when the agent $name it", async ({ file, before }) => {
    const run = manager.beginRun("agent");
    agentWrite("agent.txt", "by agent");
    agentWrite(file, "agent text");
    await save(file, "agent text, typo fixed");

    const [result] = manager.rewindTo(run);

    expect(read(file)).toBe("agent text, typo fixed");
    expect(result).toMatchObject({
      restored: [],
      deleted: ["agent.txt"],
      errors: [],
      kept: [file]
    });
    expect(result!.incomplete).toBeUndefined();
    expect(manager.listRunFiles(run).map((row) => row.relPath)).toEqual([file]);

    expect(manager.revertFile(run, file)).toMatchObject({ paths: [file] });
    expect(existsSync(at(file)) ? read(file) : null).toBe(before);
  });

  it("is restored by a later rewind once the user's change is undone", async () => {
    const run = manager.beginRun("agent");
    agentWrite("shared.txt", "agent text");
    await save("shared.txt", "agent text, typo fixed");
    const [mine] = manager.listRuns();
    manager.rewindTo(run);

    manager.revertFile(mine!.runId, "shared.txt");
    manager.rewindTo(run);

    expect(read("shared.txt")).toBe("original");
    expect(manager.listRuns()).toEqual([]);
  });

  it("does not stop the rewind before the target, and is reported once", async () => {
    const first = manager.beginRun("first");
    agentWrite("shared.txt", "one");
    agentWrite("agent.txt", "one");
    manager.beginRun("second");
    agentWrite("shared.txt", "two");
    await save("shared.txt", "mine");

    const results = manager.rewindTo(first);

    expect(results.map((entry) => entry.kept)).toEqual([["shared.txt"], []]);
    expect(results.flatMap((entry) => entry.errors)).toEqual([]);
    expect(existsSync(at("agent.txt"))).toBe(false);
    expect(read("shared.txt")).toBe("mine");
  });

  it("does not report a file the user deleted that the agent had created", async () => {
    const run = manager.beginRun("agent");
    agentWrite("scaffold.txt", "by agent");
    await explorer("delete", "scaffold.txt");

    expect(manager.rewindTo(run)[0]).toMatchObject({ errors: [], kept: [] });
  });

  it("does not join a later agent write to the kept run", async () => {
    const run = manager.beginRun("agent");
    agentWrite("shared.txt", "agent text");
    await save("shared.txt", "mine");
    manager.rewindTo(run);

    agentWrite("later.txt", "background work");

    expect(manager.listRunFiles(run).map((row) => row.relPath)).toEqual(["shared.txt"]);
  });
});

describe("what the chat is told after a rewind", () => {
  async function rewindInChat(runId: string, store = new AgentStore()) {
    const action = await handleGenerationAction(
      {
        deps: {
          checkpointManager: manager,
          store,
          agentController: { truncateConversationHistory: () => undefined }
        } as unknown as IpcServerDeps,
        broadcastState: () => undefined
      },
      "rewindTo",
      { runId }
    );
    return {
      result: (action as { result: { errors: string[]; kept: string[] } }).result,
      notices: store.getState().messages.map((message) => [message.noticeKind, message.text])
    };
  }

  /** The agent moves a file that is gone from its new place by the time of the rewind. */
  function agentMoveThatCannotBeUndone(): void {
    writeFileSync(at("report.txt"), "first draft");
    expect(manager.moveSubject("report.txt", "final.txt").performed).toBe(true);
    rmSync(at("final.txt"));
  }

  async function agentWriteTheUserKeeps(): Promise<void> {
    agentWrite("shared.txt", "agent text");
    await save("shared.txt", "mine");
  }

  const restored = expect.not.stringContaining("Not restored");
  const keptNotice = ["checkpoint_kept", "Your newer changes were kept in: shared.txt"];

  it("says nothing about kept or failed files when there are none", async () => {
    const run = manager.beginRun("agent");
    agentWrite("agent.txt", "by agent");

    const { result, notices } = await rewindInChat(run);

    expect(result).toMatchObject({ errors: [], kept: [] });
    expect(notices).toEqual([["checkpoint_restored", restored]]);
  });

  it("counts nothing where no file had to go back", async () => {
    const { notices } = await rewindInChat(manager.beginRun("agent"));

    expect(notices).toEqual([
      ["checkpoint_restored", "⏪ Checkpoint restored — no file changes to undo."]
    ]);
  });

  it("names what the undone part started and left running, and only that", async () => {
    const store = new AgentStore();
    const shell = getShellManager(root);
    const start = (command: string, sessionId: string) =>
      shell.start(command, 0, {
        escalate: true,
        owner: { orchestrator: {}, submit: {}, sessionId }
      });
    const { sessionId } = store.getState();
    start("sleep 61", sessionId).startedAt -= 60_000;
    const run = manager.beginRun("agent");
    agentWrite("agent.txt", "by agent");
    start("sleep 62", sessionId);
    start("sleep 63", "another-chat");

    const { notices } = await rewindInChat(run, store);
    killAllShellTasksForWorkspace(root);

    expect(notices).toEqual([
      ["checkpoint_restored", restored],
      ["checkpoint_still_running", expect.stringContaining(": sleep 62. ")]
    ]);
  });

  it("names kept files in a line of their own, not as a failure", async () => {
    const run = manager.beginRun("agent");
    await agentWriteTheUserKeeps();

    const { result, notices } = await rewindInChat(run);

    expect(result).toMatchObject({ errors: [], kept: ["shared.txt"] });
    expect(notices).toEqual([["checkpoint_restored", restored], keptNotice]);
    expect(notices.flat().join()).not.toContain("⚠️");
  });

  it("reports a failed restore without a kept line", async () => {
    const run = manager.beginRun("agent");
    agentMoveThatCannotBeUndone();

    const { result, notices } = await rewindInChat(run);

    expect(result.kept).toEqual([]);
    expect(result.errors).toEqual([expect.stringContaining("report.txt")]);
    expect(notices).toEqual([
      ["checkpoint_restored", expect.stringContaining("Not restored: report.txt")]
    ]);
  });

  it("names a failed and a kept file once each", async () => {
    const run = manager.beginRun("agent");
    agentMoveThatCannotBeUndone();
    await agentWriteTheUserKeeps();

    const { result, notices } = await rewindInChat(run);

    expect(result.kept).toEqual(["shared.txt"]);
    expect(result.errors).toEqual([expect.stringContaining("report.txt")]);
    expect(notices).toEqual([
      ["checkpoint_restored", expect.stringContaining("Not restored: report.txt")],
      keptNotice
    ]);
    expect(notices[0]![1]).not.toContain("shared.txt");
  });
});

describe("a whiteboard the user saved", () => {
  it("is not taken back with the agent's run", async () => {
    const run = manager.beginRun("agent");
    agentWrite("agent.txt", "by agent");

    const action = await handleCanvasAction({ deps: deps() }, "saveWhiteboard", {
      path: "artifacts/plan/plan.html",
      spec: { title: "Plan", elements: [] }
    });
    expect((action as { result: { success: boolean } }).result.success).toBe(true);
    const spec = "artifacts/plan/plan.whiteboard.json";
    const saved = existsSync(at(spec)) ? read(spec) : null;
    expect(manager.listRunFiles(run).map((row) => row.relPath)).toEqual(["agent.txt"]);

    manager.rewindTo(run);

    expect(existsSync(at("artifacts/plan/plan.html"))).toBe(true);
    expect(saved === null ? null : read(spec)).toBe(saved);
  });
});

describe("what a sibling chat is told this one wrote", () => {
  it("names the agent's files, not the user's", async () => {
    manager.beginRun("agent");
    agentWrite("agent.txt", "by agent");
    await save("mine.txt", "user text");

    expect(recentCheckpointWrites(manager)?.files).toEqual(["agent.txt"]);
  });
});

describe("the user's own undo", () => {
  it("takes back a new file", async () => {
    const created = await explorer("createFile", "notes.md", { content: "draft" });
    expect(manager.revertFile(created.runId!, "notes.md")).toMatchObject({ outcome: "deleted" });
    expect(existsSync(at("notes.md"))).toBe(false);
  });

  it("takes back a folder rename after a later edit inside", async () => {
    await explorer("createFolder", "drafts");
    await save("drafts/idea.md", "first");
    const renamed = await explorer("rename", "drafts", { newPath: "notes" });
    await save("notes/idea.md", "second");

    expect(manager.revertFile(renamed.runId!, "notes")).not.toHaveProperty("error");
    expect(read("drafts/idea.md")).toBe("second");
    expect(existsSync(at("notes"))).toBe(false);
  });

  it("refuses to take back a rename once the old name is taken again", async () => {
    const renamed = await explorer("rename", "old.txt", { newPath: "new.txt" });
    await save("old.txt", "a fresh file");

    expect(manager.revertFile(renamed.runId!, "new.txt")).toHaveProperty("error");
    expect(read("old.txt")).toBe("a fresh file");
  });

  it("refuses to remove a new folder that has been filled since", async () => {
    manager.beginRun("agent");
    const created = await explorer("createFolder", "drafts");
    writeFileSync(at("drafts/idea.md"), "do not lose");

    expect(manager.revertFile(created.runId!, "drafts")).toMatchObject({
      error: expect.any(String)
    });
    expect(read("drafts/idea.md")).toBe("do not lose");
  });

  it("targets the user's own run while the agent is running", async () => {
    manager.beginRun("agent");
    agentWrite("agent.txt", "by agent");
    generating = true;
    const first = await explorer("createFile", "a.md", { content: "a" });
    const second = await explorer("createFile", "b.md", { content: "b" });

    expect(second.runId).not.toBe(first.runId);
    expect(manager.revertFile(second.runId!, "b.md")).toMatchObject({ outcome: "deleted" });
    expect(existsSync(at("a.md"))).toBe(true);
    expect(read("agent.txt")).toBe("by agent");
  });

  it("does not push agent checkpoints out of the retention window", async () => {
    const run = manager.beginRun("agent");
    agentWrite("agent.txt", "by agent");
    for (let n = 0; n < 25; n += 1) await explorer("createFile", `n${n}.md`);

    expect(manager.listRuns().map((entry) => entry.runId)).toContain(run);
  });
});
