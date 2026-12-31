import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { beforeEach, describe, expect, it } from "vitest";

import { CheckpointManager } from "./checkpoint-manager.js";

let root = "";
let manager: CheckpointManager;

const at = (rel: string) => path.join(root, rel);
const read = (rel: string) => (existsSync(at(rel)) ? readFileSync(at(rel), "utf8") : null);

function agentWrite(rel: string, content: string): void {
  manager.recordBeforeWrite(rel);
  writeFileSync(at(rel), content);
  manager.recordAfterWrite(rel);
}

beforeEach(() => {
  root = makeTempDirSync("mokun-rewind-undo-");
  manager = new CheckpointManager(root, "chat-1");
  writeFileSync(at("plan.txt"), "original");
  writeFileSync(at("old.txt"), "to be moved");
  writeFileSync(at("gone.txt"), "to be deleted");
});

/** Two runs that edit, create, delete and move. */
function twoRuns(): { first: string; second: string } {
  const first = manager.beginRun("first");
  agentWrite("plan.txt", "first");
  agentWrite("new.txt", "created");
  const second = manager.beginRun("second");
  agentWrite("plan.txt", "second");
  manager.removeSubject(at("gone.txt"));
  manager.moveSubject(at("old.txt"), at("moved.txt"));
  return { first, second };
}

const FILES = ["plan.txt", "new.txt", "gone.txt", "old.txt", "moved.txt"];
const state = () => FILES.map(read);

describe("undoing a rewind", () => {
  it("brings back every file of every run, and the runs can be rewound again", () => {
    const { first, second } = twoRuns();
    const before = state();

    expect(manager.rewindTo(first).every((run) => run.undoable)).toBe(true);
    const rewound = state();
    expect(rewound).toEqual(["original", null, "to be deleted", "to be moved", null]);
    expect(manager.listRuns()).toEqual([]);

    expect(manager.undoRewind()?.errors).toEqual([]);
    expect(state()).toEqual(before);
    expect(manager.listRuns().map((run) => run.runId)).toEqual([second, first]);

    manager.rewindTo(first);
    expect(state()).toEqual(rewound);
  });

  it("names a file something wrote after the rewind", () => {
    const { first } = twoRuns();
    manager.rewindTo(first);
    expect(manager.changedSinceRewind()).toEqual([]);

    writeFileSync(at("plan.txt"), "typed in another editor");

    expect(manager.changedSinceRewind()).toEqual(["plan.txt"]);
  });

  it("ends with the next run of the agent, not with a save of the user", () => {
    const { first } = twoRuns();
    manager.rewindTo(first);
    manager.recordUserWrite("plan.txt", { label: "save", duringRun: false });
    expect(manager.previewRewind(first).files).toEqual([]);
    expect(manager.undoRewind()).not.toBeNull();

    manager.rewindTo(first);
    manager.beginRun("next");

    expect(manager.undoRewind()).toBeNull();
  });

  it("is not offered when a deleted folder had to be moved back", () => {
    const run = manager.beginRun("clean up");
    agentWrite("plan.txt", "by agent");
    mkdirSync(at("dir"));
    writeFileSync(at("dir/a.txt"), "a");
    manager.removeSubject(at("dir"));
    expect(existsSync(at("dir"))).toBe(false);

    expect(manager.previewRewind(run).undoable).toBe(false);
    expect(manager.rewindTo(run).some((result) => result.undoable)).toBe(false);
    expect(read("dir/a.txt")).toBe("a");
    expect(manager.undoRewind()).toBeNull();
  });
});

describe("previewing a rewind", () => {
  it("names the files of the whole range once and changes nothing", () => {
    const { first, second } = twoRuns();
    const before = state();

    expect(manager.previewRewind(first)).toEqual({ files: [...FILES].sort(), undoable: true });
    expect(manager.previewRewind(second).files).not.toContain("new.txt");
    expect(state()).toEqual(before);
  });

  it("leaves out a run of the user's own", () => {
    const run = manager.beginRun("agent");
    agentWrite("plan.txt", "by agent");
    manager.recordUserWrite("old.txt", { label: "save", duringRun: false });
    writeFileSync(at("old.txt"), "saved by the user");
    rmSync(at("gone.txt"));

    expect(manager.previewRewind(run).files).toEqual(["plan.txt"]);
  });

  it.each([false, true])(
    "names only what the restore changes when the user edited the agent's file (agent again: %s)",
    (agentAgain) => {
      const run = manager.beginRun("agent");
      agentWrite("plan.txt", "by agent");
      agentWrite("old.txt", "by agent");
      const edited = "edited by the user";
      manager.recordUserWrite("plan.txt", { label: "save", duringRun: false, writes: edited });
      writeFileSync(at("plan.txt"), edited);
      if (agentAgain) {
        manager.beginRun("agent again");
        agentWrite("plan.txt", "by agent, later");
      }

      const { files } = manager.previewRewind(run);
      const results = manager.rewindTo(run);

      expect(files).toEqual(agentAgain ? ["old.txt", "plan.txt"] : ["old.txt"]);
      expect([...new Set(results.flatMap((result) => result.restored))].sort()).toEqual(files);
      expect(read("plan.txt")).toBe(edited);
    }
  );
});
