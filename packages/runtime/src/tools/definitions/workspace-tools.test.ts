import { execFile as execFileCallback } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { makeTempDir, makeTempDirSync } from "@mokun/core/test-support";
import { endSessionState } from "../../utils/session-end.js";
import { stopAllFileContextWatchers } from "../file-context-watcher.js";
import {
  getWriteTools,
  notifyWorkspaceAgentEdit,
  recordWorkspaceRead,
  refreshWorkspaceSummaryFn,
  releaseWorkspaceReadState
} from "./workspace-tools.js";

const execFile = promisify(execFileCallback);

describe("refreshWorkspaceSummaryFn", () => {
  let tmpDir: string;

  beforeAll(async () => {
    tmpDir = await makeTempDir("mokun-ws-summary-");
    await writeFile(path.join(tmpDir, "readme.txt"), "hello\n", "utf8");
  });

  it("includes git status line for repositories", async () => {
    await execFile("git", ["init"], { cwd: tmpDir });
    await execFile("git", ["checkout", "-b", "feature/test"], { cwd: tmpDir });
    await execFile("git", ["add", "readme.txt"], { cwd: tmpDir });
    await execFile(
      "git",
      ["-c", "user.email=test@example.com", "-c", "user.name=Test", "commit", "-m", "init"],
      { cwd: tmpDir }
    );

    const summary = await refreshWorkspaceSummaryFn(tmpDir);
    expect(summary).toContain("git: repository");
    expect(summary).toContain("branch: feature/test");
    expect(summary).toContain("working tree:");
    const exclude = await readFile(path.join(tmpDir, ".git", "info", "exclude"), "utf8");
    expect(exclude).toContain(".mokun/");
    expect(exclude).toContain(".codegraph/");
    await expect(readFile(path.join(tmpDir, ".gitignore"), "utf8")).rejects.toMatchObject({
      code: "ENOENT"
    });
  });

  it("names the project's virtualenv interpreter only when one exists", async () => {
    const withVenv = makeTempDirSync("ws-venv-");
    await mkdir(path.join(withVenv, ".venv", "bin"), { recursive: true });
    await writeFile(path.join(withVenv, ".venv", "bin", "python"), "", "utf8");
    const summary = await refreshWorkspaceSummaryFn(withVenv);
    expect(summary).toContain(
      "python: project virtualenv `.venv/` (interpreter `.venv/bin/python`)"
    );
    const without = await refreshWorkspaceSummaryFn(makeTempDirSync("ws-novenv-"));
    expect(without).not.toContain("python:");
  });

  it("reports non-git workspaces", async () => {
    const plainDir = await makeTempDir("mokun-ws-plain-");
    const summary = await refreshWorkspaceSummaryFn(plainDir);
    expect(summary).toContain("git: not a repository");
    await expect(readFile(path.join(plainDir, ".gitignore"), "utf8")).rejects.toMatchObject({
      code: "ENOENT"
    });
  });
});

describe("per-session read state (concurrent chats in one checkout)", () => {
  afterEach(() => {
    stopAllFileContextWatchers();
  });

  async function workspace(): Promise<string> {
    const root = await makeTempDir("mokun-read-state-");
    await writeFile(path.join(root, "a.ts"), "v1\n", "utf8");
    return root;
  }

  it("a session that never read the file may overwrite it", async () => {
    const root = await workspace();
    await recordWorkspaceRead(root, "a.ts", [], "session-a");

    await getWriteTools(root, [], "session-b").write("a.ts", "from b\n");
    expect(await readFile(path.join(root, "a.ts"), "utf8")).toBe("from b\n");
  });

  it("another session's write makes my earlier read stale", async () => {
    const root = await workspace();
    await recordWorkspaceRead(root, "a.ts", [], "session-a");
    await recordWorkspaceRead(root, "a.ts", [], "session-b");

    await getWriteTools(root, [], "session-b").write("a.ts", "from b\n");
    notifyWorkspaceAgentEdit(root, "a.ts", "session-b");

    await expect(getWriteTools(root, [], "session-a").write("a.ts", "from a\n")).rejects.toThrow(
      /changed since you last read it/
    );
    // B keeps editing on its own fresh record.
    await getWriteTools(root, [], "session-b").write("a.ts", "from b again\n");
  });

  it("a released session holds no read state, so its overwrite is not refused", async () => {
    const root = await workspace();
    await recordWorkspaceRead(root, "a.ts", [], "session-a");
    releaseWorkspaceReadState("session-a");
    await getWriteTools(root, [], "session-a").write("a.ts", "from a\n");
    expect(await readFile(path.join(root, "a.ts"), "utf8")).toBe("from a\n");
  });

  it("the session-end announcement drops the session's write tools and read record", async () => {
    const root = await workspace();
    await recordWorkspaceRead(root, "a.ts", [], "session-ended");
    const before = getWriteTools(root, [], "session-ended");
    expect(getWriteTools(root, [], "session-ended")).toBe(before);

    endSessionState("session-ended");

    expect(getWriteTools(root, [], "session-ended")).not.toBe(before);
    await getWriteTools(root, [], "session-ended").write("a.ts", "after end\n");
    expect(await readFile(path.join(root, "a.ts"), "utf8")).toBe("after end\n");
  });
});
