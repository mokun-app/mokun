import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { beforeEach, describe, expect, it } from "vitest";

import { AgentStore } from "../../agent/store/agent-store.js";
import { CheckpointManager } from "../../checkpoints/checkpoint-manager.js";
import type { IpcServerDeps } from "../ipc-server-deps.js";
import {
  revertCheckpointFile,
  rewindTo,
  undoneCheckpointFiles,
  type RewindParams
} from "./checkpoint-rewind-actions.js";
import { writeWorkspaceFileAction } from "./workspace-inspector-actions.js";

let root = "";
let manager: CheckpointManager;
let deps: IpcServerDeps;
/** What the conversation was told. */
let facts: string[];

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
  facts = [];
  deps = {
    workspaceRoot: root,
    checkpointManager: manager,
    store: new AgentStore(),
    agentController: {
      truncateConversationHistory: () => undefined,
      warmSideCallLane: () => ({ noteHistoryFact: (fact: string) => facts.push(fact) > 0 })
    }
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

describe("redoing one undone file", () => {
  const undo = (runId: string, rel: string) =>
    revertCheckpointFile(deps, { runId, path: rel, onChanged: "overwrite" });
  const redo = (runId: string, rel: string, onChanged?: "overwrite") =>
    revertCheckpointFile(deps, { runId, path: rel, redo: true, ...(onChanged && { onChanged }) });

  it("tells the conversation whose decision it was, and nothing when nothing was undone", () => {
    const run = manager.beginRun("agent");
    agentWrite("plan.txt", "by agent");
    foreignWrite("plan.txt", "typed in another editor");
    revertCheckpointFile(deps, { runId: run, path: "plan.txt" });
    expect(facts).toEqual([]);

    undo(run, "plan.txt");
    redo(run, "plan.txt");
    expect(facts).toHaveLength(2);
    expect(facts[0]).toMatch(/^\[USER COMMIT\] The user undid your change in plan\.txt/);
    expect(facts[0]).toContain("do not put it back unasked");
    expect(facts[1]).toContain("had undone in plan.txt back in");
  });

  it("puts the change back, and undo and redo can follow each other", async () => {
    const run = manager.beginRun("agent");
    agentWrite("plan.txt", "by agent");

    for (let round = 0; round < 2; round += 1) {
      expect(undo(run, "plan.txt")).toMatchObject({ success: true, redoable: true });
      expect(read("plan.txt")).toBe("original");
      expect((await undoneCheckpointFiles(deps, { runId: run })).paths).toEqual(["plan.txt"]);
      expect(redo(run, "plan.txt")).toMatchObject({ success: true, path: "plan.txt" });
      expect(read("plan.txt")).toBe("by agent");
      expect((await undoneCheckpointFiles(deps, { runId: run })).paths).toEqual([]);
    }
  });

  it("brings a created file back and removes a deleted one again", () => {
    const run = manager.beginRun("agent");
    agentWrite("fresh.txt", "new");
    manager.removeSubject(at("notes.txt"));

    expect(undo(run, "fresh.txt")).toMatchObject({ outcome: "deleted", redoable: true });
    expect(undo(run, "notes.txt")).toMatchObject({ outcome: "restored", redoable: true });
    expect(redo(run, "fresh.txt").success).toBe(true);
    expect(redo(run, "notes.txt").success).toBe(true);
    expect(read("fresh.txt")).toBe("new");
    expect(existsSync(at("notes.txt"))).toBe(false);

    expect(undo(run, "notes.txt").success).toBe(true);
    expect(read("notes.txt")).toBe("original notes");
  });

  it("redoes a move as a unit", () => {
    const run = manager.beginRun("agent");
    manager.moveSubject(at("plan.txt"), at("renamed.txt"));

    expect(undo(run, "renamed.txt")).toMatchObject({ success: true, redoable: true });
    expect(read("plan.txt")).toBe("original");
    expect(redo(run, "renamed.txt").success).toBe(true);
    expect(existsSync(at("plan.txt"))).toBe(false);
    expect(read("renamed.txt")).toBe("original");
    expect(undo(run, "renamed.txt").success).toBe(true);
    expect(read("plan.txt")).toBe("original");
  });

  it("asks before it overwrites what was written after the undo", () => {
    const run = manager.beginRun("agent");
    agentWrite("plan.txt", "by agent");
    undo(run, "plan.txt");
    foreignWrite("plan.txt", "typed in another editor");

    expect(redo(run, "plan.txt")).toMatchObject({ success: false, changedFiles: ["plan.txt"] });
    expect(read("plan.txt")).toBe("typed in another editor");
    expect(redo(run, "plan.txt", "overwrite").success).toBe(true);
    expect(read("plan.txt")).toBe("by agent");
  });

  it("survives a restart although the run holds nothing else", async () => {
    const run = manager.beginRun("agent");
    agentWrite("plan.txt", "by agent");
    undo(run, "plan.txt");
    expect(manager.listRuns()).toEqual([]);

    manager = new CheckpointManager(root, "chat-1");
    deps = { ...deps, checkpointManager: manager } as IpcServerDeps;
    manager.beginRun("the next message");
    expect((await undoneCheckpointFiles(deps, { runId: run })).paths).toEqual(["plan.txt"]);
    expect(redo(run, "plan.txt").success).toBe(true);
    expect(read("plan.txt")).toBe("by agent");
    expect(manager.listRuns().map((r) => r.runId)).toContain(run);
  });

  it("refuses what no undo stored", () => {
    const run = manager.beginRun("agent");
    agentWrite("plan.txt", "by agent");
    expect(redo(run, "plan.txt")).toMatchObject({ success: false });
    expect(read("plan.txt")).toBe("by agent");
  });
});
