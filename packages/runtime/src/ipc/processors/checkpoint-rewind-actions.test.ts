import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { beforeEach, describe, expect, it } from "vitest";

import { AgentStore } from "../../agent/store/agent-store.js";
import { CheckpointManager } from "../../checkpoints/checkpoint-manager.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import { revertCheckpointFile, rewindTo, type RewindParams } from "./checkpoint-rewind-actions.js";
import { writeWorkspaceFileAction } from "./workspace-inspector-actions.js";

let root = "";
let manager: CheckpointManager;
let deps: IpcServerDeps;

const at = (rel: string) => path.join(root, rel);
const read = (rel: string) => readFileSync(at(rel), "utf8");
/** A write Mokun hears nothing about: a foreign editor's save. */
const foreignWrite = (rel: string, content: string) => writeFileSync(at(rel), content);

function agentWrite(rel: string, content: string): void {
  manager.recordBeforeWrite(rel);
  writeFileSync(at(rel), content);
  manager.recordAfterWrite(rel);
}

function shellWrite(rel: string, content: string): void {
  writeFileSync(at(rel), content);
  manager.recordShellChanges([{ absPath: at(rel), change: "modified" }]);
}

const rewind = (runId: string, onChanged?: RewindParams["onChanged"]) =>
  rewindTo(deps, { runId, ...(onChanged ? { onChanged } : {}) }) as {
    success: boolean;
    reason?: string;
    changedFiles?: string[];
    kept?: string[];
  };

beforeEach(() => {
  root = makeTempDirSync("mokun-rewind-changed-");
  manager = new CheckpointManager(root, "chat-1");
  deps = {
    workspaceRoot: root,
    checkpointManager: manager,
    store: new AgentStore(),
    agentController: { truncateConversationHistory: () => undefined }
  } as unknown as IpcServerDeps;
  writeFileSync(at("plan.txt"), "original");
  writeFileSync(at("notes.txt"), "original notes");
});

describe("restoring a checkpoint over files something else wrote since", () => {
  it("names them and touches nothing until the user answers", () => {
    const run = manager.beginRun("agent");
    agentWrite("plan.txt", "by agent");
    agentWrite("notes.txt", "by agent");
    foreignWrite("plan.txt", "typed in another editor");

    const asked = rewind(run);

    expect(asked).toMatchObject({ success: false, changedFiles: ["plan.txt"] });
    expect(asked.reason).toContain("plan.txt");
    expect(read("plan.txt")).toBe("typed in another editor");
    expect(read("notes.txt")).toBe("by agent");
  });

  it("overwrites them when told to", () => {
    const run = manager.beginRun("agent");
    agentWrite("plan.txt", "by agent");
    foreignWrite("plan.txt", "typed in another editor");

    expect(rewind(run, "overwrite").success).toBe(true);
    expect(read("plan.txt")).toBe("original");
  });

  it("keeps them and restores the rest when told to", () => {
    const run = manager.beginRun("agent");
    agentWrite("plan.txt", "by agent");
    agentWrite("notes.txt", "by agent");
    foreignWrite("plan.txt", "typed in another editor");

    expect(rewind(run, "keep")).toMatchObject({ success: true, kept: ["plan.txt"] });
    expect(read("plan.txt")).toBe("typed in another editor");
    expect(read("notes.txt")).toBe("original notes");
  });

  it("sees a change to a file only an earlier run in the range wrote", () => {
    const first = manager.beginRun("first");
    agentWrite("plan.txt", "by agent");
    manager.beginRun("second");
    agentWrite("notes.txt", "by agent");
    foreignWrite("plan.txt", "typed in another editor");

    expect(rewind(first).changedFiles).toEqual(["plan.txt"]);
  });

  it("asks when a foreign write replaced the user's own save in Mokun", async () => {
    const run = manager.beginRun("agent");
    agentWrite("plan.txt", "by agent");
    await writeWorkspaceFileAction(deps, { path: "plan.txt", content: "saved in Mokun" });
    foreignWrite("plan.txt", "typed in another editor");

    expect(rewind(run).changedFiles).toEqual(["plan.txt"]);
  });
});

describe("the conversation of a restored checkpoint", () => {
  it("is saved as it stands after the restore", () => {
    const run = manager.beginRun("agent");
    agentWrite("plan.txt", "by agent");
    const message = { id: "m1", role: "user", text: "Rewrite the plan", createdAt: 1, order: 0 };
    deps.store.setState((prev) => ({
      ...prev,
      messages: [{ ...message, checkpointRunId: run } as never]
    }));
    const saved: string[][] = [];
    deps.persistSession = () =>
      saved.push(deps.store.getState().messages.map((message) => message.role));

    expect(rewind(run).success).toBe(true);
    expect(saved).toEqual([["system"]]);
  });
});

describe("restoring a checkpoint without a foreign change", () => {
  it.each<[string, () => void]>([
    ["the agent wrote it twice", () => agentWrite("plan.txt", "by agent again")],
    ["the agent's shell command changed it", () => shellWrite("plan.txt", "formatted")],
    ["it already holds what the restore writes", () => foreignWrite("plan.txt", "original")],
    ["it is gone", () => rmSync(at("plan.txt"))]
  ])("does not ask when %s", (_name, change) => {
    const run = manager.beginRun("agent");
    agentWrite("plan.txt", "by agent");
    change();

    expect(rewind(run).success).toBe(true);
    expect(read("plan.txt")).toBe("original");
  });

  it("does not ask for the user's own save in Mokun, which stays", async () => {
    const run = manager.beginRun("agent");
    agentWrite("plan.txt", "by agent");
    await writeWorkspaceFileAction(deps, { path: "plan.txt", content: "saved in Mokun" });

    expect(rewind(run)).toMatchObject({ success: true, kept: ["plan.txt"] });
    expect(read("plan.txt")).toBe("saved in Mokun");
  });
});

describe("undoing one file something else wrote since", () => {
  it("asks for that file only, then overwrites it when told to", () => {
    const run = manager.beginRun("agent");
    agentWrite("plan.txt", "by agent");
    agentWrite("fresh.txt", "by agent");
    foreignWrite("plan.txt", "typed in another editor");

    expect(revertCheckpointFile(deps, { runId: run, path: "fresh.txt" }).success).toBe(true);
    expect(existsSync(at("fresh.txt"))).toBe(false);

    const asked = revertCheckpointFile(deps, { runId: run, path: "plan.txt" });
    expect(asked).toMatchObject({ success: false, changedFiles: ["plan.txt"] });
    expect(read("plan.txt")).toBe("typed in another editor");

    const answered = { runId: run, path: "plan.txt", onChanged: "overwrite" as const };
    expect(revertCheckpointFile(deps, answered).success).toBe(true);
    expect(read("plan.txt")).toBe("original");
  });

  it("asks before it discards the user's own save in Mokun", async () => {
    const run = manager.beginRun("agent");
    agentWrite("plan.txt", "by agent");
    await writeWorkspaceFileAction(deps, { path: "plan.txt", content: "saved in Mokun" });

    const undo = { runId: run, path: "plan.txt" };
    expect(revertCheckpointFile(deps, undo).changedFiles).toEqual(["plan.txt"]);
    expect(read("plan.txt")).toBe("saved in Mokun");
    expect(revertCheckpointFile(deps, { ...undo, onChanged: "overwrite" }).success).toBe(true);
    expect(read("plan.txt")).toBe("original");
  });

  it("does not ask over a later change of the agent", () => {
    const run = manager.beginRun("first");
    agentWrite("plan.txt", "by agent");
    manager.beginRun("second");
    agentWrite("plan.txt", "by agent again");

    expect(revertCheckpointFile(deps, { runId: run, path: "plan.txt" }).success).toBe(true);
  });
});
