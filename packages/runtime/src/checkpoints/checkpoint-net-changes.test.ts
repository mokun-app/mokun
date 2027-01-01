import { mkdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { beforeEach, describe, expect, it } from "vitest";

import { runFileChangePreview } from "../ipc/file-change-preview.js";
import { CheckpointManager } from "./checkpoint-manager.js";

let root = "";
let manager: CheckpointManager;
const at = (rel: string) => path.join(root, rel);
const lines = (count: number) => Array.from({ length: count }, (_, i) => `line ${i}\n`).join("");

function agentWrite(rel: string, content: string): void {
  manager.recordBeforeWrite(rel);
  writeFileSync(at(rel), content);
  manager.recordAfterWrite(rel);
}

beforeEach(() => {
  root = makeTempDirSync("mokun-net-changes-");
  manager = new CheckpointManager(root, "chat-1");
  writeFileSync(at("plan.txt"), "one\ntwo\n");
});

describe("what a run left behind", () => {
  it("counts a file against the state before the run, however often it was written", () => {
    const run = manager.beginRun("write the guide");
    agentWrite("guide.md", lines(400));
    agentWrite("guide.md", lines(1500));
    agentWrite("plan.txt", "one\nthree\n");
    agentWrite("plan.txt", "one\nfour\n");

    expect(manager.netChanges(run, ["guide.md", at("plan.txt")])).toEqual({
      named: [
        { path: "guide.md", additions: 1500, deletions: 0 },
        { path: at("plan.txt"), additions: 1, deletions: 1 }
      ],
      others: []
    });
  });

  it("knows a file that came and went, and one put back, as unchanged", () => {
    const run = manager.beginRun("try it");
    agentWrite("scratch.test.ts", "check");
    manager.removeSubject(at("scratch.test.ts"));
    agentWrite("plan.txt", "changed");
    agentWrite("plan.txt", "one\ntwo\n");

    expect(manager.netChanges(run, ["scratch.test.ts", "plan.txt"])).toEqual({
      named: [
        { path: "scratch.test.ts", unchanged: true },
        { path: "plan.txt", unchanged: true }
      ],
      others: []
    });
    expect(manager.undoneFiles(run).discarded).toEqual([]);
  });

  it("lists a file once after its folder moved out and a link took its place", () => {
    const run = manager.beginRun("a second draft");
    mkdirSync(at("draft"));
    agentWrite("draft/notes.md", lines(3));
    const outside = path.join(makeTempDirSync("mokun-net-moved-"), "draft");
    renameSync(at("draft"), outside);
    symlinkSync(outside, at("draft"));

    const net = manager.netChanges(run, ["draft/notes.md"]);
    expect(net?.named.map((change) => change.path)).toEqual(["draft/notes.md"]);
    expect(net?.others).toEqual([]);
  });

  it("lists what a command changed and no step names", () => {
    const run = manager.beginRun("install it");
    writeFileSync(at("lock.json"), "{}\n");
    manager.recordShellChanges([{ absPath: at("lock.json"), change: "created" }]);
    expect(manager.netChanges(run, [])).toEqual({
      named: [],
      others: [{ path: "lock.json", additions: 1, deletions: 0 }]
    });
  });

  it("does not take a deletion of an earlier run's file for an undone change", () => {
    manager.beginRun("create it");
    agentWrite("new.txt", "a\nb\n");
    const removal = manager.beginRun("remove it again");
    manager.removeSubject(at("new.txt"));

    expect(manager.undoneFiles(removal).discarded).toEqual([]);
    expect(manager.netChanges(removal, [])?.others).toEqual([
      { path: "new.txt", additions: 0, deletions: 2 }
    ]);
  });
});

describe("one run's diff of a file", () => {
  const preview = (run: string, rel: string) => runFileChangePreview(root, rel, [], manager, run);

  it("holds only that run's change once a later run wrote the file", async () => {
    const first = manager.beginRun("first");
    agentWrite("plan.txt", "one\ntwo\nthree\n");
    const second = manager.beginRun("second");
    agentWrite("plan.txt", "one\ntwo\nthree\nfour\n");

    expect(await preview(first, "plan.txt")).toMatchObject({ additions: 1, deletions: 0 });
    expect((await preview(first, "plan.txt")).diff).toContain("+three");
    expect((await preview(second, "plan.txt")).diff).toContain("+four");
  });

  it("compares a created and a deleted file with nothing", async () => {
    mkdirSync(at("notes"));
    const created = manager.beginRun("create it");
    agentWrite("notes/new.txt", "a\nb\n");
    expect(await preview(created, "notes/new.txt")).toMatchObject({ additions: 2, deletions: 0 });

    const removed = manager.beginRun("remove it");
    manager.removeSubject(at("notes/new.txt"));
    expect(await preview(removed, "notes/new.txt")).toMatchObject({ additions: 0, deletions: 2 });
    rmSync(at("notes"), { recursive: true });
    expect(await preview(created, "plan.txt")).toMatchObject({ success: false });
  });
});
