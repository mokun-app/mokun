import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { PROJECT_AGENT_DEFINITION_REL_DIRS } from "../contracts/agent-definition-dirs.js";
import { PROJECT_COMMAND_REL_DIRS } from "../contracts/command-file-dirs.js";
import { PROJECT_SKILL_REL_DIRS } from "../utils/skill-paths.js";
import {
  ensureHarnessOwnedExclude,
  excludeCoversDirectory,
  HARNESS_EXCLUDE_COMMENT,
  harnessExcludeAddition
} from "./harness-owned-exclude.js";
import { HARNESS_OWNED_DIRECTORIES } from "./harness-owned-paths.js";

const git = (cwd: string, ...args: string[]): string =>
  execFileSync("git", args, { cwd, encoding: "utf8" });

function repo(): string {
  const root = makeTempDirSync("mokun-exclude-repo-");
  git(root, "init", "-q");
  return root;
}

const excludeOf = (root: string): string =>
  readFileSync(path.join(root, ".git", "info", "exclude"), "utf8");

function isIgnored(cwd: string, rel: string): boolean {
  try {
    git(cwd, "check-ignore", "-q", rel);
    return true;
  } catch {
    return false;
  }
}

describe("excludeCoversDirectory", () => {
  it("honours directory, content, anchored and broader patterns", () => {
    for (const covering of [
      ".mokun",
      ".mokun/",
      "/.mokun/",
      ".mokun/*",
      ".mokun/**",
      "**/.mokun/"
    ]) {
      expect(excludeCoversDirectory(`${covering}\n`, ".mokun"), covering).toBe(true);
    }
  });

  it("does not count comments, negations or nested patterns", () => {
    expect(excludeCoversDirectory("# .mokun/\n", ".mokun")).toBe(false);
    expect(excludeCoversDirectory(".mokun/\n!.mokun/\n", ".mokun")).toBe(false);
    expect(excludeCoversDirectory("src/.mokun/\n", ".mokun")).toBe(false);
  });
});

describe("harnessExcludeAddition", () => {
  it("writes the comment once and only the missing directories", () => {
    const first = harnessExcludeAddition("");
    expect(first?.text.startsWith(`${HARNESS_EXCLUDE_COMMENT}\n.codegraph/\n`)).toBe(true);
    for (const dir of HARNESS_OWNED_DIRECTORIES) {
      expect(excludeCoversDirectory(first!.text, dir), dir).toBe(true);
    }
    expect(harnessExcludeAddition(first!.text)).toBeUndefined();
    const partial = harnessExcludeAddition(`${HARNESS_EXCLUDE_COMMENT}\n.mokun/\n`);
    expect(partial?.added).toEqual([".codegraph/"]);
    expect(partial?.text).toBe("\n.codegraph/\n");
  });

  it("separates the block from a file without a trailing newline", () => {
    expect(harnessExcludeAddition("keep-me")?.text.startsWith("\n\n")).toBe(true);
  });
});

describe("ensureHarnessOwnedExclude", () => {
  it("lists the directories in .git/info/exclude and leaves .gitignore alone", async () => {
    const root = repo();
    writeFileSync(path.join(root, ".gitignore"), "node_modules/\n");
    const result = await ensureHarnessOwnedExclude(root);
    expect(result.applied).toBe(true);
    expect(excludeOf(root)).toContain(HARNESS_EXCLUDE_COMMENT);
    expect(readFileSync(path.join(root, ".gitignore"), "utf8")).toBe("node_modules/\n");
    expect(isIgnored(root, ".mokun/x")).toBe(true);
    expect(isIgnored(root, ".codegraph/x")).toBe(true);
  });

  it("leaves what a team shares from .mokun to git, in a subfolder too", async () => {
    const root = repo();
    await ensureHarnessOwnedExclude(root);
    const shared = [
      ...PROJECT_SKILL_REL_DIRS.map((dir) => `${dir}/tides/SKILL.md`),
      `${PROJECT_COMMAND_REL_DIRS.mokun}/release.md`,
      `${PROJECT_AGENT_DEFINITION_REL_DIRS.mokun}/reviewer.md`,
      ".mokun/hooks.json"
    ];
    for (const file of shared) {
      expect(isIgnored(root, file), file).toBe(false);
      expect(isIgnored(root, `apps/web/${file}`), file).toBe(false);
    }
    for (const file of [".mokun/sessions/a.json", ".mokun/mcp.json", "apps/web/.mokun/tmp/x"]) {
      expect(isIgnored(root, file), file).toBe(true);
    }
  });

  it("opens a block that hid the whole folder and keeps the user's own lines", async () => {
    const root = repo();
    const exclude = path.join(root, ".git", "info", "exclude");
    const block = `${HARNESS_EXCLUDE_COMMENT}\n.codegraph/\n.mokun/\n`;
    writeFileSync(exclude, `scratch/\n\n${block}`);
    expect((await ensureHarnessOwnedExclude(root)).applied).toBe(true);
    expect(excludeOf(root).startsWith("scratch/\n\n")).toBe(true);
    expect(isIgnored(root, ".mokun/commands/release.md")).toBe(false);
    expect(isIgnored(root, ".mokun/sessions/a.json")).toBe(true);
    expect((await ensureHarnessOwnedExclude(root)).applied).toBe(false);

    writeFileSync(exclude, `.mokun/\n\n${HARNESS_EXCLUDE_COMMENT}\n.codegraph/\n`);
    expect((await ensureHarnessOwnedExclude(root)).applied).toBe(false);
  });

  it("does not create a .gitignore", async () => {
    const root = repo();
    await ensureHarnessOwnedExclude(root);
    expect(existsSync(path.join(root, ".gitignore"))).toBe(false);
  });

  it("is idempotent", async () => {
    const root = repo();
    await ensureHarnessOwnedExclude(root);
    const once = excludeOf(root);
    const again = await ensureHarnessOwnedExclude(root);
    expect(again).toEqual({ applied: false, added: [] });
    expect(excludeOf(root)).toBe(once);
  });

  it("keeps the user's lines and appends only what is missing", async () => {
    const root = repo();
    const exclude = path.join(root, ".git", "info", "exclude");
    mkdirSync(path.dirname(exclude), { recursive: true });
    writeFileSync(exclude, "# mine\nscratch/\n.mokun/");
    const result = await ensureHarnessOwnedExclude(root);
    expect(result.added).toEqual([".codegraph/"]);
    const text = excludeOf(root);
    expect(text.startsWith("# mine\nscratch/\n.mokun/\n")).toBe(true);
    expect(text.match(/^\.mokun\/$/gm)).toHaveLength(1);
    expect(isIgnored(root, ".codegraph/x")).toBe(true);
  });

  it("writes nothing when the user's exclude already covers both", async () => {
    const root = repo();
    const exclude = path.join(root, ".git", "info", "exclude");
    mkdirSync(path.dirname(exclude), { recursive: true });
    writeFileSync(exclude, ".*\n");
    expect(await ensureHarnessOwnedExclude(root)).toEqual({ applied: false, added: [] });
    expect(excludeOf(root)).toBe(".*\n");
  });

  it("creates info/ when the repository has none", async () => {
    const root = repo();
    execFileSync("rm", ["-rf", path.join(root, ".git", "info")]);
    expect((await ensureHarnessOwnedExclude(root)).applied).toBe(true);
    expect(isIgnored(root, ".mokun/x")).toBe(true);
  });

  it("writes a linked worktree's block into the common directory's exclude", async () => {
    const root = repo();
    git(
      root,
      "-c",
      "user.email=alice@example.com",
      "-c",
      "user.name=Alice",
      "commit",
      "--allow-empty",
      "-q",
      "-m",
      "init"
    );
    const linked = path.join(makeTempDirSync("mokun-exclude-wt-"), "linked");
    git(root, "worktree", "add", "-q", linked);
    const result = await ensureHarnessOwnedExclude(linked);
    expect(result.applied).toBe(true);
    expect(excludeOf(root)).toContain(HARNESS_EXCLUDE_COMMENT);
    expect(isIgnored(linked, ".mokun/x")).toBe(true);
    expect(isIgnored(linked, ".codegraph/x")).toBe(true);
    expect(existsSync(path.join(linked, ".gitignore"))).toBe(false);
  });

  it("writes nothing outside a git repository", async () => {
    const plain = makeTempDirSync("mokun-exclude-plain-");
    expect(await ensureHarnessOwnedExclude(plain)).toEqual({ applied: false, added: [] });
    expect(existsSync(path.join(plain, ".git"))).toBe(false);
    expect(existsSync(path.join(plain, ".gitignore"))).toBe(false);
  });

  it("does not follow a linked exclude file", async () => {
    const root = repo();
    const outside = makeTempDirSync("mokun-exclude-out-");
    const target = path.join(outside, "target");
    writeFileSync(target, "keep\n");
    const exclude = path.join(root, ".git", "info", "exclude");
    execFileSync("rm", ["-f", exclude]);
    symlinkSync(target, exclude);
    expect(await ensureHarnessOwnedExclude(root)).toEqual({ applied: false, added: [] });
    expect(readFileSync(target, "utf8")).toBe("keep\n");
  });
});
