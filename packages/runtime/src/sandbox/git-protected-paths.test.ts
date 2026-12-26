import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { afterEach, describe, expect, it, vi } from "vitest";

import { mokunConfigDir } from "../utils/config-dir.js";
import {
  commandNamesProjectConsentFiles,
  commandNamesUserAgentDefinitions
} from "./project-protected-paths.js";
import {
  configHooksPath,
  GIT_CONTROL_ENTRIES,
  gitProtectedPaths,
  linkedWorktreeCommonDir
} from "./git-protected-paths.js";
import { buildSeatbeltProfile, escapeSeatbeltPath } from "./profile-generator.js";

describe("commandNamesProjectConsentFiles", () => {
  it.each([
    "echo x > .mokun/agents/a.md",
    "echo x > ./.mokun/./agents/a.md",
    "echo x > src/../.mokun/agents/a.md",
    'cp x ".claude/agents/a.md"',
    "cd .mokun && touch agents/a.md",
    "cd .claude; cd agents && touch a",
    "rm .mok*/ag*",
    "rm -r .{mokun,claude}/agents",
    "rm -rf ./.mokun//agents",
    "cd .mokun && echo x > agents/a.md",
    "cp a .claude/./agents/",
    "mv a .mokun/x/../agents/b",
    "cd .mokun/x && cd ../agents && rm a",
    "sed -i s/a/b/ .claude/agents/a.md",
    "echo hi | tee .mokun/agents/a.md",
    "find .claude/agents -delete",
    "find .claude/agents -exec rm {} ;",
    "git checkout -- .claude/agents/a.md",
    'bash -c "echo x > .claude/agents/a.md"',
    "(cd .claude && ls); touch .claude/agents/a",
    "cd .claude && (cd src); touch agents/a"
  ])("refuses %s", (command) => {
    expect(commandNamesProjectConsentFiles(command)).toBe(true);
  });

  it("leaves unrelated commands alone", () => {
    expect(commandNamesProjectConsentFiles("cat .mokun/checkpoints/x")).toBe(false);
    expect(commandNamesProjectConsentFiles("ls src agents-docs")).toBe(false);
  });

  it.each([
    "ls *",
    "git add *",
    "awk '{print $1}' f",
    "[ -f x ] && echo ok",
    "ls src/agents && cat .claude/x",
    "grep -r agents .claude/settings.json",
    "ls .claude/*",
    "ls .[a-z]*/[a-z]*",
    "ls .claude/[ag",
    "cd src && ls agents; cat .mokun/x",
    "ls .claude/agents",
    "git diff -- .claude/agents",
    "cat .mokun/agents/a.md",
    "cd .mokun && cat agents/a.md",
    "ls .mok*/ag*",
    "cp .claude/agents/a.md .",
    "sed s/a/b/ .claude/agents/a.md",
    "(cd .claude && ls); touch agents/a",
    "echo '.claude agents'",
    "grep x .claude/agents/a.md | tee out",
    "git log -- .mokun/agents",
    "find .claude/agents -exec cat {} ;",
    "cat .claude/agents/a.md > out"
  ])("allows %s", (command) => {
    expect(commandNamesProjectConsentFiles(command)).toBe(false);
  });
});

describe("commandNamesUserAgentDefinitions", () => {
  it("refuses writes, moves and deletes in absolute, home and cd spellings", () => {
    const home = os.homedir();
    expect(commandNamesUserAgentDefinitions(`rm ${home}/.claude/agents/a.md`)).toBe(true);
    expect(commandNamesUserAgentDefinitions("echo x > ~/.claude/agents/a.md")).toBe(true);
    expect(commandNamesUserAgentDefinitions("echo x > $HOME/.claude/agents/./a.md")).toBe(true);
    expect(commandNamesUserAgentDefinitions("cd ~/.claude && mv x agents/y")).toBe(true);
  });

  it("keeps a quoted path with spaces as one word", () => {
    const agents = path.join(mokunConfigDir(), "agents");
    expect(commandNamesUserAgentDefinitions(`echo x > "${agents}/a.md"`)).toBe(true);
    expect(commandNamesUserAgentDefinitions(`cd "${path.dirname(agents)}" && touch agents/a`)).toBe(
      true
    );
    expect(commandNamesUserAgentDefinitions(`rm '${agents}/a.md'`)).toBe(true);
    expect(commandNamesUserAgentDefinitions("echo '.claude agents'")).toBe(false);
    expect(commandNamesUserAgentDefinitions(`cat "${agents}/a.md"`)).toBe(false);
  });

  it("decides by write target, not by verb", () => {
    const home = os.homedir();
    const read = [
      `grep x ${home}/.claude/agents/a.md | tee out`,
      `sed 's/a/b/' ${home}/.claude/agents/a.md`,
      `git -C ${home}/.claude log --`,
      `find ${home}/.claude/agents -exec cat {} ;`,
      `cat ${home}/.claude/agents/a.md > out`,
      `cp ${home}/.claude/agents/a.md .`
    ];
    for (const command of read) expect(commandNamesUserAgentDefinitions(command)).toBe(false);
    expect(commandNamesUserAgentDefinitions(`echo x | tee ${home}/.claude/agents/a.md`)).toBe(true);
    expect(commandNamesUserAgentDefinitions(`sed -i s/a/b/ ${home}/.claude/agents/a.md`)).toBe(
      true
    );
    expect(commandNamesUserAgentDefinitions(`cp a.md ${home}/.claude/agents/`)).toBe(true);
    expect(commandNamesUserAgentDefinitions(`(cd ${home}/.claude); touch agents/a`)).toBe(false);
  });

  it("allows plain reads and unrelated folders", () => {
    const home = os.homedir();
    expect(commandNamesUserAgentDefinitions(`cat ${home}/.claude/agents/a.md`)).toBe(false);
    expect(commandNamesUserAgentDefinitions("ls ~/.claude/agents 2>&1")).toBe(false);
    expect(commandNamesUserAgentDefinitions("rm ~/.claude/skills/x")).toBe(false);
    expect(commandNamesUserAgentDefinitions("rm ~/.claude-agents/x")).toBe(false);
    expect(commandNamesUserAgentDefinitions("rm x; cat ~/.claude/y agents")).toBe(false);
  });
});

function mkGitDir(dir: string, entries = true): void {
  fs.mkdirSync(path.join(dir, "hooks"), { recursive: true });
  fs.writeFileSync(path.join(dir, "HEAD"), "ref: refs/heads/main\n");
  if (!entries) return;
  fs.writeFileSync(path.join(dir, "config"), "[core]\n");
  fs.writeFileSync(path.join(dir, "config.worktree"), "");
  fs.writeFileSync(path.join(dir, "commondir"), "../..\n");
}

/** A top-level repo with a submodule, a hooksPath, a nested repo and a linked-worktree gitfile. */
function seedRepos(): { root: string; gitDirs: string[]; hooksPath: string } {
  const root = fs.realpathSync(makeTempDirSync("mokun-gitparity-"));
  const top = path.join(root, ".git");
  mkGitDir(top);
  fs.writeFileSync(path.join(top, "config"), "[core]\n\thooksPath = .husky/_\n");
  const hooksPath = path.join(root, ".husky", "_");
  fs.mkdirSync(hooksPath, { recursive: true });
  const module = path.join(top, "modules", "lib");
  mkGitDir(module);
  const nested = path.join(root, "vendor", "lib", ".git");
  mkGitDir(nested);
  const main = path.join(root, "main-repo", ".git");
  mkGitDir(main);
  const linked = path.join(main, "worktrees", "feat");
  mkGitDir(linked);
  fs.mkdirSync(path.join(root, "feat"));
  fs.writeFileSync(path.join(root, "feat", ".git"), `gitdir: ${linked}\n`);
  fs.mkdirSync(path.join(root, "node_modules", "dep", ".git"), { recursive: true });
  return { root, gitDirs: [top, module, nested, main, linked], hooksPath };
}

describe("git control entries across adapters", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it("every adapter covers every control entry of every git dir", async () => {
    const { root, gitDirs, hooksPath } = seedRepos();
    const home = fs.realpathSync(makeTempDirSync("mokun-gitparity-home-"));
    vi.spyOn(os, "homedir").mockReturnValue(home);
    const bin = makeTempDirSync("mokun-gitparity-bwrap-");
    fs.writeFileSync(path.join(bin, "bwrap"), "#!/bin/sh\n", { mode: 0o755 });
    vi.stubEnv("MOKUN_BWRAP_PATH", path.join(bin, "bwrap"));
    const { buildSeatbeltProfile } = await import("./profile-generator.js");
    const { buildBwrapArgv } = await import("./linux-bwrap.js");
    const { windowsProjectDenies } = await import("./windows-project-denies.js");

    const input = { workspaceRoot: root, fullNetwork: false };
    const profile = buildSeatbeltProfile(input);
    const { argv } = buildBwrapArgv(input, ["/bin/sh"]);
    const denied = windowsProjectDenies(input).denyWrite;

    const expectedDirs = [
      hooksPath,
      ...gitDirs.flatMap((dir) =>
        GIT_CONTROL_ENTRIES.filter((e) => e.kind === "dir").map((e) => path.join(dir, e.name))
      )
    ];
    const gitfile = path.join(root, "feat", ".git");
    const expectedFiles = [
      gitfile,
      ...gitDirs.flatMap((dir) =>
        GIT_CONTROL_ENTRIES.filter((e) => e.kind === "file").map((e) => path.join(dir, e.name))
      )
    ];
    expect(GIT_CONTROL_ENTRIES.map((e) => e.name)).toContain("commondir");
    const removable = new Set(gitProtectedPaths(root).removable);
    const seatbeltDeny = (target: string, filter: "subpath" | "literal") =>
      removable.has(target)
        ? new RegExp(`\\(deny file-write-create [^)]*\\(${filter} "${target}"\\)\\)`).test(profile)
        : profile.includes(`(deny file-write* (${filter} "${target}"))`);
    for (const dir of expectedDirs) {
      expect(seatbeltDeny(dir, "subpath"), dir).toBe(true);
      expect(
        argv.some((a, i) => a === "--ro-bind" && argv[i + 1] === dir),
        dir
      ).toBe(true);
      expect(denied, dir).toContain(dir);
    }
    for (const file of expectedFiles) {
      expect(seatbeltDeny(file, "literal"), file).toBe(true);
      expect(
        argv.some((a, i) => a === "--ro-bind" && argv[i + 1] === file),
        file
      ).toBe(true);
      expect(denied, file).toContain(file);
    }
    // Seatbelt alone can forbid a rename: the repositories and their parents keep their place.
    for (const folder of [root, path.join(root, "vendor", "lib"), path.join(root, "main-repo")]) {
      expect(profile, folder).toContain(`(deny file-write-unlink (literal "${folder}"))`);
    }
    // Dependency trees are not walked for nested repositories.
    expect(profile).not.toContain(path.join(root, "node_modules"));
  });

  it("seatbelt denies a control file that does not exist yet", async () => {
    const root = fs.realpathSync(makeTempDirSync("mokun-gitparity-late-"));
    mkGitDir(path.join(root, ".git"), false);
    vi.spyOn(os, "homedir").mockReturnValue(fs.realpathSync(makeTempDirSync("mokun-gitparity-h-")));
    const { buildSeatbeltProfile } = await import("./profile-generator.js");
    const profile = buildSeatbeltProfile({ workspaceRoot: root, fullNetwork: false });
    expect(profile).toContain(
      `(deny file-write* (literal "${path.join(root, ".git", "commondir")}"))`
    );
  });
});

describe("configHooksPath", () => {
  it("reads core.hooksPath only from the core section", () => {
    expect(configHooksPath('[core]\n\thooksPath = ".husky/_" # x\n')).toBe(".husky/_");
    expect(configHooksPath("[alias]\n\thookspath = x\n[core]\n\tbare = false\n")).toBeUndefined();
    expect(configHooksPath("[core] hooksPath = h\n")).toBe("h");
  });
});

describe("linkedWorktreeCommonDir", () => {
  const git = (cwd: string, ...args: string[]): string =>
    execFileSync("git", args, { cwd, encoding: "utf8" });

  function repositoryWithWorktree(): { main: string; linked: string } {
    const base = fs.realpathSync(makeTempDirSync("mokun-wt-common-"));
    const main = path.join(base, "main");
    fs.mkdirSync(main);
    git(main, "init", "-q");
    git(
      main,
      "-c",
      "user.name=Dev",
      "-c",
      "user.email=dev@example.test",
      "commit",
      "-q",
      "--allow-empty",
      "-m",
      "one"
    );
    git(main, "worktree", "add", "-q", "../linked");
    return { main, linked: path.join(base, "linked") };
  }

  it("names the main repository's git dir for a linked worktree, and nothing for the main one", () => {
    const { main, linked } = repositoryWithWorktree();
    expect(linkedWorktreeCommonDir(linked)).toBe(path.join(main, ".git"));
    expect(linkedWorktreeCommonDir(main)).toBeUndefined();
    expect(linkedWorktreeCommonDir(makeTempDirSync("mokun-wt-none-"))).toBeUndefined();
  });

  it("does not believe a gitfile whose git dir does not point back at the workspace", () => {
    const { main, linked } = repositoryWithWorktree();
    // The same pointer, copied into a folder the repository never linked.
    const copy = path.join(path.dirname(linked), "copy");
    fs.mkdirSync(copy);
    fs.copyFileSync(path.join(linked, ".git"), path.join(copy, ".git"));
    expect(linkedWorktreeCommonDir(copy)).toBeUndefined();

    // A pointer at a folder that only looks like a worktree git dir.
    const forged = path.join(path.dirname(linked), "forged");
    const lookalike = path.join(path.dirname(linked), "store", "worktrees", "x");
    fs.mkdirSync(forged);
    fs.mkdirSync(lookalike, { recursive: true });
    fs.writeFileSync(path.join(lookalike, "commondir"), "../..\n");
    fs.writeFileSync(path.join(lookalike, "gitdir"), `${path.join(forged, ".git")}\n`);
    fs.writeFileSync(path.join(forged, ".git"), `gitdir: ${lookalike}\n`);
    expect(linkedWorktreeCommonDir(forged)).toBeUndefined();

    // A pointer straight at a repository (no `worktrees/<name>` in between).
    const direct = path.join(path.dirname(linked), "direct");
    fs.mkdirSync(direct);
    fs.writeFileSync(path.join(direct, ".git"), `gitdir: ${path.join(main, ".git")}\n`);
    expect(linkedWorktreeCommonDir(direct)).toBeUndefined();
  });

  it("keeps the control entries of that git dir among the protected paths", () => {
    const { main, linked } = repositoryWithWorktree();
    const common = linkedWorktreeCommonDir(linked)!;
    const paths = gitProtectedPaths(linked);
    expect(paths.files).toEqual(
      expect.arrayContaining([path.join(common, "config"), path.join(common, "commondir")])
    );
    expect(paths.dirs).toContain(path.join(main, ".git", "hooks"));
  });
});

describe("gitProtectedPaths", () => {
  it("covers submodule git dirs and config.worktree", () => {
    const root = makeTempDirSync("mokun-gitprot-");
    const module = path.join(root, ".git", "modules", "lib");
    fs.mkdirSync(path.join(module, "hooks"), { recursive: true });
    fs.writeFileSync(path.join(module, "HEAD"), "ref: refs/heads/main\n");
    const nested = path.join(module, "modules", "deep");
    fs.mkdirSync(nested, { recursive: true });
    fs.writeFileSync(path.join(nested, "HEAD"), "ref: refs/heads/main\n");
    const paths = gitProtectedPaths(root);
    expect(paths.dirs.some((p) => p.includes(path.join("modules", "lib", "hooks")))).toBe(true);
    expect(paths.dirs.some((p) => p.includes(path.join("deep", "hooks")))).toBe(true);
    expect(paths.files).toContain(path.join(paths.gitEntries[0]!, "config.worktree"));
    expect(paths.files).toContain(path.join(paths.gitEntries[0]!, "modules", "lib", "commondir"));
  });

  it("protects the whole modules and worktrees folder once its listing outgrows the bound", () => {
    const root = makeTempDirSync("mokun-gitprot-cap-");
    const git = path.join(root, ".git");
    const MORE_THAN_BOUND = 70;
    for (let i = 0; i < MORE_THAN_BOUND; i++) {
      const module = path.join(git, "modules", `m${String(i).padStart(3, "0")}`);
      fs.mkdirSync(module, { recursive: true });
      fs.writeFileSync(path.join(module, "HEAD"), "ref: refs/heads/main\n");
      fs.mkdirSync(path.join(git, "worktrees", `w${i}`), { recursive: true });
    }
    const paths = gitProtectedPaths(root);
    const canonicalGit = paths.gitEntries[0]!;
    expect(paths.dirs).toContain(path.join(canonicalGit, "modules"));
    expect(paths.dirs).toContain(path.join(canonicalGit, "worktrees"));
  });

  it("leaves a modules folder within the bound to its per-repository entries", () => {
    const root = makeTempDirSync("mokun-gitprot-nocap-");
    const module = path.join(root, ".git", "modules", "lib");
    fs.mkdirSync(module, { recursive: true });
    fs.writeFileSync(path.join(module, "HEAD"), "ref: refs/heads/main\n");
    const paths = gitProtectedPaths(root);
    expect(paths.dirs).not.toContain(path.join(paths.gitEntries[0]!, "modules"));
  });

  it("follows a gitfile to its git dir and the common dir of a linked worktree", () => {
    const base = makeTempDirSync("mokun-gitprot-wt-");
    const main = path.join(base, "main", ".git");
    const linked = path.join(main, "worktrees", "feat");
    fs.mkdirSync(linked, { recursive: true });
    fs.writeFileSync(path.join(linked, "commondir"), "../..\n");
    const work = path.join(base, "feat");
    fs.mkdirSync(work);
    fs.writeFileSync(path.join(work, ".git"), `gitdir: ${linked}\n`);
    const paths = gitProtectedPaths(work);
    expect(paths.dirs).toEqual(
      expect.arrayContaining([path.join(linked, "hooks"), path.join(main, "hooks")])
    );
    expect(paths.files).toEqual(
      expect.arrayContaining([path.join(linked, "config"), path.join(main, "config")])
    );
  });

  it("finds a nested repository and protects nothing without a repository", () => {
    const root = fs.realpathSync(makeTempDirSync("mokun-gitprot-nested-"));
    expect(gitProtectedPaths(root)).toEqual({
      gitEntries: [],
      ancestors: [],
      dirs: [],
      files: [],
      removable: [],
      pinned: []
    });
    mkGitDir(path.join(root, "vendor", "lib", ".git"));
    expect(gitProtectedPaths(root).dirs).toContain(
      path.join(root, "vendor", "lib", ".git", "hooks")
    );
  });

  it("protects every nested repository, however many the workspace holds", () => {
    const root = fs.realpathSync(makeTempDirSync("mokun-gitprot-many-"));
    for (let i = 0; i < 70; i += 1) mkGitDir(path.join(root, `lib-${i}`, ".git"), false);
    const found = gitProtectedPaths(root);
    expect(found.gitEntries).toHaveLength(70);
    expect(found.dirs).toContain(path.join(root, "lib-69", ".git", "hooks"));
  });

  it("rediscovers a repository created after a first scan, and lists its ancestors", () => {
    const root = fs.realpathSync(makeTempDirSync("mokun-gitprot-cache-"));
    fs.mkdirSync(path.join(root, "pkg", "deep"), { recursive: true });
    expect(gitProtectedPaths(root).gitEntries).toEqual([]);
    mkGitDir(path.join(root, "pkg", "deep", ".git"));
    const found = gitProtectedPaths(root);
    expect(found.gitEntries).toEqual([path.join(root, "pkg", "deep", ".git")]);
    expect(found.ancestors).toEqual(
      expect.arrayContaining([root, path.join(root, "pkg"), path.join(root, "pkg", "deep")])
    );
  });

  it("covers linked worktree git dirs and a gitfile's own content", () => {
    const base = fs.realpathSync(makeTempDirSync("mokun-gitprot-wtdirs-"));
    const main = path.join(base, ".git");
    const linked = path.join(main, "worktrees", "feat");
    fs.mkdirSync(linked, { recursive: true });
    const paths = gitProtectedPaths(base);
    expect(paths.files).toContain(path.join(linked, "commondir"));
    expect(paths.files).toContain(path.join(linked, "config.worktree"));
    expect(paths.dirs).toContain(path.join(linked, "hooks"));

    const work = fs.realpathSync(makeTempDirSync("mokun-gitprot-gitfile-"));
    fs.writeFileSync(path.join(work, ".git"), `gitdir: ${linked}\n`);
    expect(gitProtectedPaths(work).files).toContain(path.join(work, ".git"));
  });

  it("marks gitfiles and linked-worktree control entries as removable, a primary repo's as sealed", () => {
    const base = fs.realpathSync(makeTempDirSync("mokun-gitprot-removable-"));
    const main = path.join(base, ".git");
    const linked = path.join(main, "worktrees", "feat");
    fs.mkdirSync(linked, { recursive: true });
    fs.writeFileSync(path.join(linked, "commondir"), "../..\n");
    fs.mkdirSync(path.join(base, "feat"));
    fs.writeFileSync(path.join(base, "feat", ".git"), `gitdir: ${linked}\n`);
    const found = gitProtectedPaths(base);
    expect(found.removable).toEqual(
      expect.arrayContaining([
        path.join(base, "feat", ".git"),
        path.join(linked, "commondir"),
        path.join(linked, "config"),
        path.join(linked, "hooks")
      ])
    );
    expect(found.pinned).toEqual([linked]);
    expect(found.removable).not.toContain(linked);
    expect(found.removable).not.toContain(path.join(main, "config"));
    expect(found.removable).not.toContain(path.join(main, "hooks"));
    expect(found.ancestors).not.toContain(path.join(base, "feat"));
    expect(found.ancestors).toContain(base);
  });

  it("denies everything but unlink on removable entries in the Seatbelt profile", () => {
    const base = fs.realpathSync(makeTempDirSync("mokun-gitprot-profile-"));
    const linked = path.join(base, ".git", "worktrees", "feat");
    fs.mkdirSync(linked, { recursive: true });
    fs.writeFileSync(path.join(linked, "commondir"), "../..\n");
    fs.mkdirSync(path.join(base, "feat"));
    const gitfile = path.join(base, "feat", ".git");
    fs.writeFileSync(gitfile, `gitdir: ${linked}\n`);
    const profile = buildSeatbeltProfile({ workspaceRoot: base, fullNetwork: false });
    const at = (target: string) => escapeSeatbeltPath(target);
    for (const target of [gitfile, path.join(linked, "commondir")]) {
      expect(profile).toMatch(
        new RegExp(`\\(deny file-write-create file-write-data [^)]*\\(literal ${at(target)}\\)\\)`)
      );
      expect(profile).not.toContain(`(deny file-write-unlink (literal ${at(target)}))`);
      expect(profile).not.toContain(`(deny file-write* (literal ${at(target)}))`);
    }
    expect(profile).toContain(`(deny file-write-create (literal ${at(linked)}))`);
    expect(profile).not.toContain(`(deny file-write-unlink (literal ${at(linked)}))`);
    const primary = path.join(base, ".git", "config");
    expect(profile).toContain(`(deny file-write* (literal ${at(primary)}))`);
    expect(profile).toContain(`(deny file-write-unlink (literal ${at(primary)}))`);
  });
});
