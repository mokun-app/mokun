import { readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { beforeEach, describe, expect, it } from "vitest";

import { CheckpointManager } from "./checkpoint-manager.js";
import { restoreCheckpointFiles } from "../ipc/processors/checkpoint-rewind-actions.js";

let root = "";
let manager: CheckpointManager;
const at = (rel: string) => path.join(root, rel);

function agentWrite(rel: string, content: string): void {
  manager.recordBeforeWrite(rel);
  writeFileSync(at(rel), content);
  manager.recordAfterWrite(rel);
}

beforeEach(() => {
  root = makeTempDirSync("mokun-before-state-");
  manager = new CheckpointManager(root, "chat-1");
  writeFileSync(at("plan.txt"), "committed");
});

describe("files whose change is gone from the disk", () => {
  it("names a created file that was removed and an edit that was put back", () => {
    const run = manager.beginRun("first");
    agentWrite("new.txt", "created");
    agentWrite("plan.txt", "edited");
    expect(manager.undoneFiles(run)).toEqual({ paths: [], discarded: [] });

    rmSync(at("new.txt"));
    expect(manager.undoneFiles(run).discarded).toEqual(["new.txt"]);
    writeFileSync(at("plan.txt"), "committed");
    expect(manager.undoneFiles(run).discarded).toEqual(["new.txt", "plan.txt"]);
  });

  it("knows a discard that goes back past an earlier run", () => {
    const first = manager.beginRun("first");
    agentWrite("plan.txt", "first");
    const second = manager.beginRun("second");
    agentWrite("plan.txt", "second");

    writeFileSync(at("plan.txt"), "committed");

    expect(manager.undoneFiles(second).discarded).toEqual(["plan.txt"]);
    expect(manager.undoneFiles(first).discarded).toEqual(["plan.txt"]);
  });

  it("keeps an undo through the run apart: that one can be put back", () => {
    const run = manager.beginRun("first");
    agentWrite("plan.txt", "first");
    agentWrite("new.txt", "created");
    manager.revertFile(run, "plan.txt");
    expect(manager.undoneFiles(run)).toEqual({ paths: ["plan.txt"], discarded: [] });
  });

  it("does not take a newer edit for a discard", () => {
    const run = manager.beginRun("first");
    agentWrite("plan.txt", "first");
    writeFileSync(at("plan.txt"), "typed since");
    expect(manager.undoneFiles(run).discarded).toEqual([]);
  });
});

describe("a discard the user made in the app", () => {
  function discard(rel: string, content: string): void {
    writeFileSync(at(rel), content);
    manager.noteDiscarded(at(rel));
  }

  it("holds on every run it took, also once something else writes the file", () => {
    const first = manager.beginRun("first");
    agentWrite("plan.txt", "first");
    const second = manager.beginRun("second");
    agentWrite("plan.txt", "second");
    discard("plan.txt", "committed");

    const third = manager.beginRun("third");
    agentWrite("plan.txt", "third");

    expect(manager.undoneFiles(first).discarded).toEqual(["plan.txt"]);
    expect(manager.undoneFiles(second).discarded).toEqual(["plan.txt"]);
    expect(manager.undoneFiles(third).discarded).toEqual([]);

    const reopened = new CheckpointManager(root, "chat-1");
    expect(reopened.undoneFiles(first).discarded).toEqual(["plan.txt"]);
  });

  it("ends for a run that writes the file again", () => {
    const run = manager.beginRun("first");
    agentWrite("plan.txt", "first");
    discard("plan.txt", "committed");
    expect(manager.undoneFiles(run).discarded).toEqual(["plan.txt"]);
    agentWrite("plan.txt", "again");
    expect(manager.undoneFiles(run).discarded).toEqual([]);
  });

  it("does not mark a file that still holds part of the change", () => {
    const run = manager.beginRun("first");
    agentWrite("plan.txt", "one\ntwo");
    discard("plan.txt", "one");
    expect(manager.undoneFiles(run).discarded).toEqual([]);
  });
});

describe("the files a restore names and counts", () => {
  it("counts a file two runs changed once, and none that is back already", () => {
    const first = manager.beginRun("first");
    agentWrite("plan.txt", "first");
    agentWrite("new.txt", "created");
    manager.beginRun("second");
    agentWrite("plan.txt", "second");
    rmSync(at("new.txt"));

    expect(manager.previewRewind(first).files).toEqual(["plan.txt"]);
    expect(restoreCheckpointFiles(manager, "chat-1", first, "overwrite")).toMatchObject({
      filesChanged: 1,
      runsUndone: 2
    });
    expect(readFileSync(at("plan.txt"), "utf8")).toBe("committed");
  });
});
