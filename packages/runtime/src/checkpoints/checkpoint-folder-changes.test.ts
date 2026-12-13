import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";

import { makeTempDir } from "@mokun/core/test-support";
import { beforeEach, describe, expect, it } from "vitest";

import { CheckpointManager } from "./checkpoint-manager.js";
import { changesWithinFolder, folderEntryPath } from "./checkpoint-folder-changes.js";

let session = "";
let folder = "";
let manager: CheckpointManager;

beforeEach(async () => {
  session = await makeTempDir("mokun-fc-session-");
  folder = await makeTempDir("mokun-fc-folder-");
  manager = new CheckpointManager(session, "chat-1");
});

async function write(rel: string, content: string): Promise<string> {
  const abs = path.join(folder, rel);
  await mkdir(path.dirname(abs), { recursive: true });
  await writeFile(abs, content, "utf8");
  return abs;
}

function record(rel: string): void {
  manager.recordBeforeWrite(path.join(folder, rel), { writeRoots: [folder] });
}

describe("changesWithinFolder", () => {
  it("classifies created, modified and deleted files of this conversation", async () => {
    await write("notes/old.md", "before");
    await write("gone.txt", "bye");
    manager.beginRun("turn 1");
    record("notes/old.md");
    await write("notes/old.md", "after");
    record("notes/new.md");
    await write("notes/new.md", "fresh");
    manager.removeSubject(path.join(folder, "gone.txt"), { writeRoots: [folder] });

    const { changes, truncated } = changesWithinFolder(manager, folder);
    expect(truncated).toBe(false);
    expect(changes.map(({ path: rel, change }) => ({ rel, change }))).toEqual([
      { rel: "gone.txt", change: "deleted" },
      { rel: "notes/new.md", change: "created" },
      { rel: "notes/old.md", change: "modified" }
    ]);
  });

  it("takes the pre-conversation state from the oldest run and the id from the newest", async () => {
    manager.beginRun("turn 1");
    record("a.txt");
    await write("a.txt", "v1");
    const first = manager.currentRunId();
    manager.beginRun("turn 2");
    record("a.txt");
    await write("a.txt", "v2");
    const second = manager.currentRunId();

    const { changes } = changesWithinFolder(manager, folder);
    expect(changes).toHaveLength(1);
    // Created by the first run, edited by the second: still a creation of this chat.
    expect(changes[0]).toMatchObject({ path: "a.txt", change: "created", runId: second });
    expect(second).not.toBe(first);
  });

  it("leaves out a file the chat created and removed again, and directories", async () => {
    manager.beginRun("turn 1");
    record("tmp.txt");
    await write("tmp.txt", "x");
    await rm(path.join(folder, "tmp.txt"));
    record("made");
    await mkdir(path.join(folder, "made"));

    expect(changesWithinFolder(manager, folder).changes).toEqual([]);
  });

  it("ignores files outside the folder (the chat's own workspace entries)", async () => {
    manager.beginRun("turn 1");
    manager.recordBeforeWrite("artifacts/report.md");
    await mkdir(path.join(session, "artifacts"), { recursive: true });
    await writeFile(path.join(session, "artifacts", "report.md"), "x", "utf8");
    record("kept.txt");
    await write("kept.txt", "y");

    expect(changesWithinFolder(manager, folder).changes.map((c) => c.path)).toEqual(["kept.txt"]);
  });

  it("hands out the path revertCheckpointFile accepts", async () => {
    await write("doc.md", "before");
    manager.beginRun("turn 1");
    record("doc.md");
    await write("doc.md", "after");

    const [change] = changesWithinFolder(manager, folder).changes;
    expect(change!.undoPath).toBe(folderEntryPath(folder, path.join(folder, "doc.md")));
    const reverted = manager.revertFile(change!.runId, change!.undoPath);
    expect("error" in reverted).toBe(false);
    expect(changesWithinFolder(manager, folder).changes).toEqual([]);
  });

  it("reports a conversation with no runs as no changes", () => {
    expect(changesWithinFolder(manager, folder)).toEqual({ changes: [], truncated: false });
  });
});
