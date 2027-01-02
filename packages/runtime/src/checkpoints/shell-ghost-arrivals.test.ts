import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { beforeEach, describe, expect, it } from "vitest";

import { CheckpointManager } from "./checkpoint-manager.js";
import {
  beginShellGhost,
  settleShellGhost,
  type ShellGhostSettlement
} from "./shell-ghost-checkpoint.js";

const LONG_AGO = "2026-01-05T08:00:00Z";
let root = "";
let manager: CheckpointManager;
let run = "";

function git(args: string[], date?: string): string {
  const who = { NAME: "Demo", EMAIL: "demo@example.com" };
  const env = Object.entries(who).flatMap(([key, value]) =>
    ["AUTHOR", "COMMITTER"].map((role) => [`GIT_${role}_${key}`, value])
  );
  return execFileSync("git", args, {
    cwd: root,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
    env: {
      ...process.env,
      ...Object.fromEntries(env),
      ...(date ? { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } : {})
    }
  });
}

const write = (rel: string, text: string) => writeFileSync(path.join(root, rel), text);

function commit(message: string, date?: string): void {
  git(["add", "-A"]);
  git(["commit", "-q", "-m", message], date);
}

/** Runs `change` as a shell command of the chat. */
async function command(change: () => void): Promise<ShellGhostSettlement> {
  const before = await beginShellGhost(root);
  if (!before.ok) throw new Error(before.reason);
  change();
  return await settleShellGhost(before.ghost, manager);
}

function agentWrite(rel: string, text: string): void {
  manager.recordBeforeWrite(rel);
  write(rel, text);
  manager.recordAfterWrite(rel);
}

const listed = (named: string[] = []) =>
  manager
    .netChanges(run, named)!
    .others.map(({ path: file }) => file)
    .sort();

beforeEach(() => {
  root = makeTempDirSync("mokun-arrivals-");
  git(["init", "-q", "-b", "main"]);
  mkdirSync(path.join(root, "src"));
  write("src/menu.txt", "soup\nbread\n");
  write("src/old.txt", "old\n");
  write("style.txt", "light\n");
  commit("start", LONG_AGO);
  git(["switch", "-q", "-c", "other"]);
  write("src/menu.txt", "soup\nbread\ncake\n");
  write("src/new.txt", "new\n");
  write("style.txt", "light\nlist\n");
  rmSync(path.join(root, "src/old.txt"));
  commit("somebody else's work", LONG_AGO);
  git(["switch", "-q", "main"]);
  manager = new CheckpointManager(root, "chat-1");
  run = manager.beginRun("bring it up to date");
});

describe("files git brought along", () => {
  it("are no work of the run, whether fast-forwarded or merged", async () => {
    const settled = await command(() => git(["merge", "-q", "other"]));
    expect(listed()).toEqual([]);
    expect(manager.listRunFiles(run)).toHaveLength(4);
    expect(settled).toMatchObject({ touched: [], deleted: [] });
    expect(settled.broughtByGit).toHaveLength(4);
  });

  it("leaves the resolved conflict of a merge that stopped", async () => {
    write("style.txt", "dark\n");
    commit("dark mode", LONG_AGO);
    await command(() => expect(() => git(["merge", "-q", "other"])).toThrow());
    agentWrite("style.txt", "dark\nlist\n");
    await command(() => commit("merge"));
    expect(listed(["style.txt"])).toEqual([]);
    expect(manager.netChanges(run, ["style.txt"])!.named).toEqual([
      { path: "style.txt", additions: 1, deletions: 0 }
    ]);
  });

  it("keeps a file the run changed afterwards", async () => {
    await command(() => git(["merge", "-q", "other"]));
    await command(() => write("src/new.txt", "new\nmore\n"));
    expect(listed()).toEqual(["src/new.txt"]);
  });

  it("keeps what a command wrote or deleted beside the merge", async () => {
    await command(() => {
      git(["merge", "-q", "other"]);
      write("notes.txt", "merged\n");
      rmSync(path.join(root, "style.txt"));
    });
    expect(listed()).toEqual(["notes.txt", "style.txt"]);
  });

  it("keeps the run's own commit, and going back to an earlier one", async () => {
    await command(() => {
      write("src/menu.txt", "tea\n");
      commit("tea only");
    });
    expect(listed()).toEqual(["src/menu.txt"]);
    git(["switch", "-q", "other"]);
    run = manager.beginRun("go back");
    await command(() => git(["reset", "-q", "--hard", "HEAD~1"]));
    expect(listed()).toHaveLength(4);
  });

  it("leaves out a switch to an older branch, and keeps what was done on it", async () => {
    git(["switch", "-q", "other"]);
    await command(() => git(["switch", "-q", "main"]));
    expect(listed()).toEqual([]);

    git(["switch", "-q", "other"]);
    run = manager.beginRun("a branch without the list");
    await command(() => {
      git(["switch", "-q", "-c", "plain", "main"]);
      write("src/menu.txt", "soup\n");
      commit("no bread");
    });
    expect(listed()).toEqual(["src/menu.txt"]);
  });

  it("keeps the user's open change a command threw away", async () => {
    write("style.txt", "my own\n");
    await command(() => git(["reset", "-q", "--hard", "other"]));
    expect(listed()).toEqual(["style.txt"]);
  });
});
