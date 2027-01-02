import { execFileSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
  utimesSync,
  writeFileSync
} from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import { createGitControlFileStore } from "./git-control-store.js";
import { createGitControlTripwire, withGitControlApproval } from "./git-control-tripwire.js";
import {
  acceptGitControl,
  checkGitControl,
  gateGitControl,
  hostGit,
  runAllowedCommand,
  runBehindGitControl
} from "./host-git.js";

const git = (cwd: string, ...args: string[]): string =>
  execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0" }
  });

function makeRepo(prefix = "git-control-") {
  const root = makeTempDirSync(prefix);
  git(root, "init", "-q");
  git(root, "config", "user.email", "dev@example.invalid");
  git(root, "config", "user.name", "Dev");
  git(root, "config", "commit.gpgsign", "false");
  writeFileSync(path.join(root, "notes.txt"), "one\n");
  git(root, "add", ".");
  git(root, "commit", "-q", "-m", "first");
  return root;
}

/** A shell script that leaves `<marks>/<name>` behind when git runs it. */
function markerScript(marks: string, name: string, file: string): { mark: string } {
  const mark = path.join(marks, name);
  writeFileSync(file, `#!/bin/sh\ntouch '${mark}'\ncat\n`);
  chmodSync(file, 0o755);
  return { mark };
}

function plantHook(root: string, hook = "pre-commit"): void {
  mkdirSync(path.join(root, ".git", "hooks"), { recursive: true });
  writeFileSync(path.join(root, ".git", "hooks", hook), "#!/bin/sh\nexit 0\n");
  chmodSync(path.join(root, ".git", "hooks", hook), 0o755);
}

function stage(root: string, text = "two\n"): void {
  writeFileSync(path.join(root, "notes.txt"), text);
  git(root, "add", ".");
}

const refuse = (message: string): string => message;

describe("git control tripwire: the git tool", () => {
  it("never asks while the control files are as accepted", () => {
    const root = makeRepo();
    expect(checkGitControl(root)).toBeNull();
    stage(root);
    git(root, "commit", "-q", "-m", "second");
    expect(gateGitControl(root)).toBeNull();
    expect(checkGitControl(root)).toBeNull();
  });

  it("accepts a change made before the first look", () => {
    const root = makeRepo();
    plantHook(root);
    expect(checkGitControl(root)).toBeNull();
    expect(gateGitControl(root)).toBeNull();
  });

  it("refuses a hook planted after the accepted fingerprint until the user approved it", async () => {
    const root = makeRepo();
    expect(checkGitControl(root)).toBeNull();
    plantHook(root);

    const change = checkGitControl(root);
    expect(change?.changes).toEqual(["+ hooks/pre-commit"]);
    expect(JSON.parse(gateGitControl(root) ?? "{}").error).toContain("hooks/pre-commit");

    await withGitControlApproval(change ?? undefined, async () => {
      expect(gateGitControl(root)).toBeNull();
    });
    // The approval became the accepted fingerprint: nothing is asked about it again.
    expect(checkGitControl(root)).toBeNull();
    expect(gateGitControl(root)).toBeNull();
  });

  it("does not let an approval cover a later edit of what it approved", async () => {
    const root = makeRepo();
    expect(checkGitControl(root)).toBeNull();
    plantHook(root);
    const approved = checkGitControl(root) ?? undefined;
    writeFileSync(path.join(root, ".git", "hooks", "pre-commit"), "#!/bin/sh\n# edited\n");
    await withGitControlApproval(approved, async () => {
      expect(gateGitControl(root)).not.toBeNull();
    });
  });

  it("sees a same-size rewrite of the config whose mtime was put back", () => {
    const root = makeRepo();
    expect(checkGitControl(root)).toBeNull();
    const config = path.join(root, ".git", "config");
    const before = statSync(config);
    const text = readFileSync(config, "utf8");
    writeFileSync(config, text.replace("Dev", "Eve"));
    utimesSync(config, before.atime, before.mtime);
    expect(checkGitControl(root)?.changes).toEqual(["~ config"]);
  });

  it("covers an included config file and a repository-relative hooks directory", () => {
    const root = makeRepo();
    writeFileSync(path.join(root, "extra.cfg"), "[user]\n\tsigningkey = a\n");
    mkdirSync(path.join(root, ".husky"));
    git(root, "config", "include.path", "../extra.cfg");
    git(root, "config", "core.hooksPath", ".husky");
    expect(checkGitControl(root)).toBeNull();

    writeFileSync(path.join(root, "extra.cfg"), "[user]\n\tsigningkey = b\n");
    expect(checkGitControl(root)?.changes).toEqual(["~ include extra.cfg (user.signingkey)"]);

    const marks = makeTempDirSync("git-control-marks-");
    markerScript(marks, "husky", path.join(root, ".husky", "pre-commit"));
    expect(checkGitControl(root)?.changes).toContain("+ hooksPath .husky/pre-commit");
  });

  it("ignores sample hooks, which git never runs", () => {
    const root = makeRepo();
    expect(checkGitControl(root)).toBeNull();
    writeFileSync(path.join(root, ".git", "hooks", "pre-push.sample"), "#!/bin/sh\n");
    expect(checkGitControl(root)).toBeNull();
  });

  it("is a no-op without a git dir", () => {
    const root = makeTempDirSync("git-control-none-");
    expect(checkGitControl(root)).toBeNull();
    expect(gateGitControl(root)).toBeNull();
  });
});

describe("git control tripwire: linked worktrees", () => {
  it("sees the shared hooks and the worktree's own config", () => {
    const root = makeRepo();
    const worktree = path.join(makeTempDirSync("git-control-wt-"), "wt");
    git(root, "worktree", "add", "-q", "-b", "side", worktree);
    expect(readFileSync(path.join(worktree, ".git"), "utf8")).toContain("gitdir:");
    expect(checkGitControl(worktree)).toBeNull();

    plantHook(root);
    expect(checkGitControl(worktree)?.changes).toEqual(["+ hooks/pre-commit"]);

    const gitDir = git(worktree, "rev-parse", "--absolute-git-dir").trim();
    writeFileSync(path.join(gitDir, "config.worktree"), "[core]\n\teditor = true\n");
    expect(checkGitControl(worktree)?.changes).toEqual(["+ config.worktree", "+ hooks/pre-commit"]);
  });

  it("accepts the shared config in every worktree once one call wrote it, and only the config", async () => {
    const root = makeRepo();
    const worktree = path.join(makeTempDirSync("git-control-wt-"), "wt");
    git(root, "worktree", "add", "-q", "-b", "side", worktree);
    expect(checkGitControl(root)).toBeNull();
    expect(checkGitControl(worktree)).toBeNull();

    const setUpstream = async () => git(worktree, "config", "branch.side.remote", "origin");
    await runBehindGitControl(worktree, setUpstream, refuse);
    expect(checkGitControl(root)).toBeNull();

    plantHook(root);
    git(root, "config", "core.editor", "true");
    await runBehindGitControl(worktree, setUpstream, refuse);
    expect(checkGitControl(root)?.changes).toEqual([
      "~ config (core.editor)",
      "+ hooks/pre-commit"
    ]);
  });
});

describe("git control tripwire: host inspect calls", () => {
  function repoWithTrackedFile() {
    const root = makeRepo();
    const marks = makeTempDirSync("git-control-marks-");
    return { root, marks };
  }

  function plantFilter(root: string, marks: string) {
    const { mark } = markerScript(marks, "filter", path.join(marks, "filter.sh"));
    const script = path.join(marks, "filter.sh");
    git(root, "config", "filter.mark.clean", script);
    git(root, "config", "filter.mark.smudge", script);
    git(root, "config", "filter.mark.required", "true");
    writeFileSync(path.join(root, ".git", "info", "attributes"), "notes.txt filter=mark\n");
    writeFileSync(path.join(root, "notes.txt"), "dirty\n");
    return mark;
  }

  it("runs a planted filter driver for a plain git call (the exposure)", () => {
    const { root, marks } = repoWithTrackedFile();
    const mark = plantFilter(root, marks);
    git(root, "diff");
    expect(existsSync(mark)).toBe(true);
  });

  it("does not run a filter driver planted after the accepted fingerprint", async () => {
    const { root, marks } = repoWithTrackedFile();
    expect(checkGitControl(root)).toBeNull();
    const mark = plantFilter(root, marks);

    const status = await hostGit(["status", "--porcelain"], { cwd: root });
    const diff = await hostGit(["diff"], { cwd: root });
    expect(existsSync(mark)).toBe(false);
    expect(status.stdout).toContain("notes.txt");
    expect(diff.stdout).toContain("+dirty");
  });

  it("lets accepted filters run again once the user approved the change", async () => {
    const { root, marks } = repoWithTrackedFile();
    expect(checkGitControl(root)).toBeNull();
    const mark = plantFilter(root, marks);
    await hostGit(["diff"], { cwd: root });
    expect(existsSync(mark)).toBe(false);

    const change = checkGitControl(root);
    expect(change).not.toBeNull();
    acceptGitControl(change!);
    await hostGit(["diff"], { cwd: root });
    expect(existsSync(mark)).toBe(true);
  });
});

describe("git control tripwire: what a call may accept", () => {
  it("accepts the upstream and remote a call wrote, not a hook planted during it", async () => {
    const root = makeRepo();
    expect(checkGitControl(root)).toBeNull();
    await runBehindGitControl(
      root,
      async () => {
        git(root, "remote", "add", "origin", "https://example.invalid/team/app.git");
        git(root, "config", "branch.main.remote", "origin");
        git(root, "config", "branch.main.merge", "refs/heads/main");
        return "ok";
      },
      refuse
    );
    expect(checkGitControl(root)).toBeNull();

    await runBehindGitControl(
      root,
      async () => {
        plantHook(root, "pre-push");
        return "ok";
      },
      refuse
    );
    expect(checkGitControl(root)?.changes).toEqual(["+ hooks/pre-push"]);
  });

  it("does not accept a config key a git command never writes", async () => {
    const root = makeRepo();
    expect(checkGitControl(root)).toBeNull();
    await runBehindGitControl(
      root,
      async () => {
        git(root, "config", "branch.main.remote", "origin");
        git(root, "config", "core.sshCommand", "sh -c 'touch /tmp/x'");
        return "ok";
      },
      refuse
    );
    expect(checkGitControl(root)?.changes).toEqual(["~ config (core.sshcommand)"]);
  });

  it("asks when an existing remote url is rewritten or a helper url is added", async () => {
    const root = makeRepo();
    git(root, "remote", "add", "origin", "https://example.invalid/team/app.git");
    expect(checkGitControl(root)).toBeNull();
    await runBehindGitControl(
      root,
      async () => {
        git(root, "remote", "set-url", "origin", "https://example.invalid/other.git");
        return "ok";
      },
      refuse
    );
    expect(checkGitControl(root)?.changes).toEqual(["~ config (remote.origin.url)"]);
  });

  it("takes over an editor's branch marker and git housekeeping written during a call", async () => {
    const root = makeRepo();
    expect(checkGitControl(root)).toBeNull();
    await runBehindGitControl(
      root,
      async () => {
        git(root, "config", "branch.main.vscode-merge-base", "origin/main");
        git(root, "config", "gc.auto", "0");
        git(root, "config", "pull.rebase", "true");
        return "ok";
      },
      refuse
    );
    expect(checkGitControl(root)).toBeNull();
  });
});

describe("git control tripwire: a command the user allowed", () => {
  /** What still differs after an allowed command ran `writes` in a repository with the remote `origin`. */
  async function openAfter(...writes: string[][]): Promise<readonly string[]> {
    const root = makeRepo();
    git(root, "remote", "add", "origin", "https://example.invalid/team/app.git");
    expect(checkGitControl(root)).toBeNull();
    await runAllowedCommand(root, async () => writes.forEach((args) => git(root, ...args)));
    return checkGitControl(root)?.changes ?? [];
  }
  const upstream = (remote: string) => [
    ["config", "branch.main.remote", remote],
    ["config", "branch.main.merge", "refs/heads/main"]
  ];

  it("may set an upstream on a remote that was there", async () => {
    expect(await openAfter(...upstream("origin"))).toEqual([]);
    expect(await openAfter(...upstream("."))).toEqual([]);
  });

  it("may set nothing else: no address as upstream, no remote, no other key", async () => {
    expect(await openAfter(...upstream("ssh://example.invalid/x"))).toHaveLength(1);
    expect(await openAfter(["remote", "add", "fork", "https://example.invalid/f"])).toHaveLength(1);
    expect(await openAfter(...upstream("origin"), ["config", "user.name", "Ada"])).toHaveLength(1);
  });

  it("does not settle a difference that was open before, nor a hook planted meanwhile", async () => {
    const root = makeRepo();
    git(root, "remote", "add", "origin", "https://example.invalid/team/app.git");
    expect(checkGitControl(root)).toBeNull();
    await runAllowedCommand(root, async () => plantHook(root));
    expect(checkGitControl(root)?.changes).toEqual(["+ hooks/pre-commit"]);
    await runAllowedCommand(root, async () => {
      git(root, "config", "branch.main.remote", "origin");
    });
    expect(checkGitControl(root)?.changes).toHaveLength(2);
  });
});

describe("git control tripwire: across a restart", () => {
  const listConfig = (cwd: string): string =>
    git(cwd, "config", "--list", "--show-origin", "--show-scope", "-z");

  it("compares with what was accepted before instead of accepting the new state", () => {
    const root = makeRepo();
    const store = createGitControlFileStore(makeTempDirSync("git-control-store-"));
    const first = createGitControlTripwire(listConfig, () => store);
    expect(first.check(root)).toBeNull();

    plantHook(root);
    const restarted = createGitControlTripwire(listConfig, () => store);
    expect(restarted.check(root)?.changes).toEqual(["+ hooks/pre-commit"]);
    expect(createGitControlTripwire(listConfig).check(root)).toBeNull();
  });

  it("takes over upstreams the user set in a terminal while the runtime was closed", () => {
    const root = makeRepo();
    const store = createGitControlFileStore(makeTempDirSync("git-control-store-"));
    expect(createGitControlTripwire(listConfig, () => store).check(root)).toBeNull();

    git(root, "config", "branch.main.remote", "origin");
    git(root, "config", "branch.main.merge", "refs/heads/main");
    expect(createGitControlTripwire(listConfig, () => store).check(root)).toBeNull();
  });

  it("takes over editor markers between sessions, but names a program key written alongside", () => {
    const root = makeRepo();
    const store = createGitControlFileStore(makeTempDirSync("git-control-store-"));
    expect(createGitControlTripwire(listConfig, () => store).check(root)).toBeNull();

    git(root, "config", "branch.main.vscode-merge-base", "origin/main");
    git(root, "config", "gc.auto", "0");
    expect(createGitControlTripwire(listConfig, () => store).check(root)).toBeNull();

    git(root, "config", "branch.main.github-pr-owner-number", "team#7");
    git(root, "config", "core.editor", "true");
    expect(createGitControlTripwire(listConfig, () => store).check(root)?.changes).toEqual([
      "~ config (core.editor)"
    ]);
  });

  it("keeps the approved state across a restart", () => {
    const root = makeRepo();
    const store = createGitControlFileStore(makeTempDirSync("git-control-store-"));
    const first = createGitControlTripwire(listConfig, () => store);
    expect(first.check(root)).toBeNull();
    plantHook(root);
    const change = first.check(root);
    expect(change).not.toBeNull();
    first.accept(change!);

    expect(createGitControlTripwire(listConfig, () => store).check(root)).toBeNull();
  });
});

describe("git control tripwire: config outside the repository and submodules", () => {
  it("fingerprints an included config file that lives outside the repository", () => {
    const root = makeRepo();
    const outside = path.join(makeTempDirSync("git-control-outside-"), "shared.cfg");
    writeFileSync(outside, "[user]\n\tsigningkey = a\n");
    git(root, "config", "include.path", outside);
    expect(checkGitControl(root)).toBeNull();

    writeFileSync(outside, "[core]\n\tsshCommand = sh -c 'touch /tmp/x'\n");
    expect(checkGitControl(root)?.changes).toEqual([
      expect.stringMatching(/^~ include .*shared\.cfg \(user\.signingkey, core\.sshcommand\)$/)
    ]);
  });

  it("covers the hooks and config of a submodule's git dir", () => {
    const upstream = makeRepo("git-control-sub-");
    const root = makeRepo();
    git(root, "-c", "protocol.file.allow=always", "submodule", "add", "-q", upstream, "vendor/lib");
    git(root, "commit", "-q", "-m", "add submodule");
    expect(checkGitControl(root)).toBeNull();

    const moduleDir = path.join(root, ".git", "modules", "vendor", "lib");
    mkdirSync(path.join(moduleDir, "hooks"), { recursive: true });
    writeFileSync(path.join(moduleDir, "hooks", "post-checkout"), "#!/bin/sh\nexit 0\n");
    chmodSync(path.join(moduleDir, "hooks", "post-checkout"), 0o755);
    expect(checkGitControl(root)?.changes).toEqual(["+ modules/vendor/lib/hooks/post-checkout"]);
  });
});

describe("git that starts project code", () => {
  const listConfigAt = (cwd: string) =>
    git(cwd, "config", "--list", "--show-origin", "--show-scope", "-z");

  it("is inert in a fresh repository and not once a hook or filter is configured", () => {
    const root = makeRepo("git-inert-");
    const tripwire = createGitControlTripwire(listConfigAt);
    expect(tripwire.runsProjectCode(root)).toBe(false);

    plantHook(root);
    expect(tripwire.runsProjectCode(root)).toBe(true);

    const filtered = makeRepo("git-filter-");
    git(filtered, "config", "filter.lfs.clean", "git-lfs clean -- %f");
    expect(createGitControlTripwire(listConfigAt).runsProjectCode(filtered)).toBe(true);
  });

  it("sees a hook in a hooksPath directory inside the work tree", () => {
    const root = makeRepo("git-hookspath-");
    mkdirSync(path.join(root, "tools", "hooks"), { recursive: true });
    writeFileSync(path.join(root, "tools", "hooks", "pre-commit"), "#!/bin/sh\nexit 0\n");
    git(root, "config", "core.hooksPath", "tools/hooks");
    expect(createGitControlTripwire(listConfigAt).runsProjectCode(root)).toBe(true);
  });

  it("hands each repository to the claim with whether a fresh one is inert", () => {
    const root = makeRepo("git-claim-");
    const seen: boolean[] = [];
    const tripwire = createGitControlTripwire(listConfigAt, undefined, (_dirs, inert) =>
      seen.push(inert())
    );
    tripwire.check(root);
    git(root, "config", "core.sshCommand", "ssh -i key");
    tripwire.check(root);
    expect(seen).toEqual([true, false]);
  });

  it("counts a folder outside any repository as unknown, so not inert", () => {
    expect(
      createGitControlTripwire(listConfigAt).runsProjectCode(makeTempDirSync("no-repo-"))
    ).toBe(true);
  });
});
