import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { beforeEach, describe, expect, it } from "vitest";

import { CheckpointManager } from "../../checkpoints/checkpoint-manager.js";
import { recentCheckpointWrites } from "../../checkpoints/checkpoint-recent-writes.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import { handleCanvasAction } from "./canvas-processor.js";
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
