import { execFileSync } from "node:child_process";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  symlinkSync,
  truncateSync,
  writeFileSync
} from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { protectedWriteTargetReason } from "../../utils/path-identity.js";
import { evaluateWriteCallBoundary } from "../policy/path-boundary-policy.js";
import {
  createSubAgentWorktree,
  removeSubAgentWorktree,
  type SubAgentWorktree
} from "./sub-agent-worktree.js";
import { formatSubAgentMerge, mergeSubAgentWorktree } from "./sub-agent-worktree-merge.js";

const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, stdio: "pipe" });

function put(folder: string, relative: string, text: string): void {
  mkdirSync(path.dirname(path.join(folder, relative)), { recursive: true });
  writeFileSync(path.join(folder, relative), text);
}

const read = (root: string, relative: string) => readFileSync(path.join(root, relative), "utf8");

/** A repository that tracks a settings file of each kind. */
function repo(excludeMokun: boolean): string {
  const root = makeTempDirSync("mokun-subagent-consent-");
  git(root, "init", "-q");
  git(root, "config", "user.name", "t");
  git(root, "config", "user.email", "t@example.com");
  if (excludeMokun) put(root, ".git/info/exclude", ".mokun/\n");
  put(root, ".mokun/settings.json", '{"a":1}\n');
  put(root, ".claude/settings.json", '{"hooks":{}}\n');
  git(root, "add", "-f", ".mokun/settings.json", ".claude/settings.json");
  git(root, "commit", "-q", "-m", "init");
  return root;
}

async function worktreeOf(root: string): Promise<SubAgentWorktree> {
  const created = await createSubAgentWorktree(root, "agent-123");
  if ("skipped" in created) throw new Error(created.skipped);
  return created;
}

describe("sub-agent worktree merge and consent files", () => {
  it.each([
    ["excluded from git", true],
    ["visible to git", false]
  ])("takes user content out of .mokun, never a consent file (%s)", async (_label, excluded) => {
    const root = repo(excluded);
    const wt = await worktreeOf(root);
    put(wt.root, ".mokun/mockups/menu/index.html", "<h1>Menu</h1>\n");
    put(wt.root, ".mokun/research/notes.md", "kiln notes\n");
    put(wt.root, ".mokun/tmp/cache.bin", "scratch\n");
    const consent = [
      ".claude/agents/helper.md",
      ".claude/settings.json",
      ".claude/settings.local.json",
      ".cursor/mcp.json",
      ".mcp.json",
      ".mokun/agents/helper.md",
      ".mokun/mcp.json",
      ".mokun/permissions.json",
      ".mokun/settings.json"
    ];
    for (const file of consent) put(wt.root, file, "widened\n");

    const merge = await mergeSubAgentWorktree(wt, {});

    expect(merge.applied.sort()).toEqual([
      ".mokun/mockups/menu/index.html",
      ".mokun/research/notes.md"
    ]);
    expect(merge.conflicts.map((c) => [c.path, c.reason]).sort()).toEqual(
      consent.map((file) => [file, "consent"])
    );
    expect(read(root, ".claude/settings.json")).toBe('{"hooks":{}}\n');
    expect(read(root, ".mokun/settings.json")).toBe('{"a":1}\n');
    expect(existsSync(path.join(root, ".mcp.json"))).toBe(false);
    expect(existsSync(path.join(root, ".mokun", "tmp", "cache.bin"))).toBe(false);
    const report = formatSubAgentMerge(merge);
    expect(report).toContain("Not taken over");
    for (const file of consent) expect(report).toContain(file);
    expect(report).not.toContain("merge them yourself");
    await removeSubAgentWorktree(wt);
  });

  it("does not take over a script the parent's hooks run", async () => {
    const root = repo(true);
    put(
      root,
      ".mokun/hooks.json",
      JSON.stringify({
        hooks: { PostToolUse: [{ hooks: [{ type: "command", command: "sh tools/fmt.sh" }] }] }
      })
    );
    put(root, "tools/fmt.sh", "echo ok\n");
    const wt = await worktreeOf(root);
    put(wt.root, "tools/fmt.sh", "echo changed\n");

    const merge = await mergeSubAgentWorktree(wt, {});

    expect(merge.conflicts.map((c) => [c.path, c.reason])).toEqual([["tools/fmt.sh", "consent"]]);
    expect(read(root, "tools/fmt.sh")).toBe("echo ok\n");
    await removeSubAgentWorktree(wt);
  });

  it("keeps the parent's own .mokun content when the sub-agent's differs", async () => {
    const root = repo(true);
    put(root, ".mokun/research/notes.md", "parent notes\n");
    const wt = await worktreeOf(root);
    put(wt.root, ".mokun/research/notes.md", "agent notes\n");
    put(root, ".mokun/research/notes.md", "parent notes, later\n");

    const merge = await mergeSubAgentWorktree(wt, {});

    expect(read(root, ".mokun/research/notes.md")).toBe("parent notes, later\n");
    expect(merge.conflicts.map((c) => [c.path, c.reason])).toEqual([
      [".mokun/research/notes.md", "parent-changed"]
    ]);
    await removeSubAgentWorktree(wt);
  });

  it.each([
    ["excluded from git", true],
    ["visible to git", false]
  ])("shows the sub-agent the .mokun content it may change (%s)", async (_label, excluded) => {
    const root = repo(excluded);
    const content = [
      ".mokun/AGENTS.md",
      ".mokun/research/kiln.md",
      ".mokun/research/glaze.md",
      ".mokun/workflows/order.json"
    ];
    for (const file of content) put(root, file, "parent line\n");
    put(root, ".mokun/permissions.json", "{}\n");
    put(root, ".mokun/tmp/scratch.txt", "x\n");
    symlinkSync(
      path.join(root, ".mokun/permissions.json"),
      path.join(root, ".mokun/research/l.md")
    );

    const wt = await worktreeOf(root);
    for (const file of content) expect(read(wt.root, file)).toBe("parent line\n");
    for (const hidden of ["permissions.json", "tmp/scratch.txt", "research/l.md"]) {
      expect(existsSync(path.join(wt.root, ".mokun", hidden))).toBe(false);
    }
    expect(lstatSync(path.join(wt.root, ".mokun/research/kiln.md")).nlink).toBe(1);
    put(wt.root, ".mokun/research/kiln.md", "parent line\nagent line\n");
    put(wt.root, ".mokun/workflows/order.json", "agent line\n");

    const merge = await mergeSubAgentWorktree(wt, {});

    expect(merge.conflicts).toEqual([]);
    expect(merge.applied.sort()).toEqual([
      ".mokun/research/kiln.md",
      ".mokun/workflows/order.json"
    ]);
    expect(read(root, ".mokun/research/kiln.md")).toBe("parent line\nagent line\n");
    await removeSubAgentWorktree(wt);
  });

  it("leaves a file over the size bound out, and never overwrites it", async () => {
    const root = repo(true);
    put(root, ".mokun/downloads/big.bin", "");
    truncateSync(path.join(root, ".mokun/downloads/big.bin"), 65 * 1024 * 1024);
    put(root, ".mokun/research/small.md", "small\n");

    const wt = await worktreeOf(root);
    expect(existsSync(path.join(wt.root, ".mokun/downloads/big.bin"))).toBe(false);
    expect(read(wt.root, ".mokun/research/small.md")).toBe("small\n");
    put(wt.root, ".mokun/downloads/big.bin", "agent\n");

    const merge = await mergeSubAgentWorktree(wt, {});

    expect(merge.conflicts.map((c) => [c.path, c.reason])).toEqual([
      [".mokun/downloads/big.bin", "ignored-exists"]
    ]);
    await removeSubAgentWorktree(wt);
  });

  it("asks or refuses before a file tool writes one inside a worktree", () => {
    const worktree = makeTempDirSync("mokun-subagent-tool-write-");
    const verdict = (file: string) =>
      protectedWriteTargetReason(path.join(worktree, file), [worktree])
        ? "refused"
        : evaluateWriteCallBoundary({
            toolName: "workspace_create",
            args: { path: file, content: "{}" },
            workspaceRoot: worktree
          })?.decision;

    expect([".claude/settings.json", ".mcp.json", ".mokun/hooks.json"].map(verdict)).toEqual([
      "ask",
      "ask",
      "ask"
    ]);
    expect([".claude/agents/x.md", ".mokun/agents/x.md"].map(verdict)).toEqual([
      "refused",
      "refused"
    ]);
    expect([".mokun/settings.json", ".mokun/permissions.json"].map(verdict)).toEqual([
      "deny",
      "deny"
    ]);
  });
});
