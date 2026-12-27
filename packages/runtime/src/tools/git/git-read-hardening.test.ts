/**
 * A prepared repository runs nothing through the git tool's reads. Sandbox mode
 * off, so the call itself is what holds; each case first shows that plain git
 * does start the program on this machine.
 */

import { execFile, execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, utimesSync, writeFileSync } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";

import { makeTempDirSync } from "@mokun/core/test-support";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  resetShellSandboxRuntimeConfig,
  setShellSandboxRuntimeConfig
} from "../../sandbox/sandbox-runtime-config.js";
import { hostGit } from "../../workspace/host-git.js";
import { marker, repositoryKit, write, type Marker } from "./git-read-test-support.js";
import { resolveCurrentBranch } from "../git-workflow-policy.js";
import { gitPrCreate } from "./git-pr-tools.js";
import { gitDiff, gitLog, gitStatus } from "./git-tools.js";

const git = (cwd: string, ...args: string[]): string =>
  execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] });
const { initRepository, commitAll, repository } = repositoryKit(git);

/** Plain git whose outcome does not matter, only what it started. */
async function plain(cwd: string, ...args: string[]): Promise<void> {
  // The program under test makes git fail; the marker is the result.
  await promisify(execFile)("git", args, { cwd }).catch(() => "failed");
}

/** Every read of the git tool, through the functions the tool calls. */
async function readAll(root: string): Promise<string[]> {
  return [
    await resolveCurrentBranch(root),
    await gitStatus(root),
    await gitDiff(root, {}),
    await gitDiff(root, { staged: true }),
    await gitLog(root, {}),
    await gitPrCreate(root, { title: "Add notes" })
  ];
}

beforeEach(() => {
  // The developer's own git config must not decide what these repositories do.
  vi.stubEnv("GIT_CONFIG_GLOBAL", path.join(makeTempDirSync("git-read-home-"), "gitconfig"));
  vi.stubEnv("GIT_CONFIG_NOSYSTEM", "1");
  setShellSandboxRuntimeConfig({ mode: "off" });
});
afterEach(() => {
  vi.unstubAllEnvs();
  resetShellSandboxRuntimeConfig();
});

/** A file whose timestamp no longer matches the index, so git has to look at it. */
function touch(root: string, name: string): void {
  const then = new Date("2001-02-03T04:05:06Z");
  utimesSync(path.join(root, name), then, then);
}

/** `prepare` builds the repository; plain `control` starts the marker, no read does. */
async function expectNeutralized(
  prepare: (mark: Marker) => string,
  control: string[] = ["diff"]
): Promise<void> {
  const exposed = marker();
  await plain(prepare(exposed), ...control);
  expect(exposed.ran(), "plain git starts the program").toBe(true);
  const mark = marker();
  await readAll(prepare(mark));
  expect(mark.ran(), "no read starts the program").toBe(false);
}

function changed(configure: (root: string, mark: Marker) => void) {
  return (mark: Marker): string => {
    const root = repository();
    configure(root, mark);
    write(root, "notes.txt", "two\n");
    return root;
  };
}

const attributes = (root: string, line: string): void => write(root, ".gitattributes", `${line}\n`);

describe("programs a repository's config names", () => {
  it("core.fsmonitor", async () => {
    await expectNeutralized(
      changed((root, mark) => git(root, "config", "core.fsmonitor", mark.script()))
    );
  });

  it("post-index-change hook in .git/hooks and under core.hooksPath", async () => {
    for (const configured of [false, true]) {
      await expectNeutralized((mark) => {
        const root = repository();
        const hooks = path.join(root, configured ? "tracked-hooks" : ".git/hooks");
        mkdirSync(hooks, { recursive: true });
        if (configured) git(root, "config", "core.hooksPath", hooks);
        writeFileSync(path.join(hooks, "post-index-change"), `#!/bin/sh\n${mark.command()}\n`);
        chmodSync(path.join(hooks, "post-index-change"), 0o755);
        touch(root, "notes.txt");
        return root;
      });
    }
  });

  it.each(["clean", "process"])("filter.<name>.%s", async (kind) => {
    await expectNeutralized(
      changed((root, mark) => {
        git(root, "config", `filter.demo.${kind}`, mark.command("cat"));
        git(root, "config", "filter.demo.required", "true");
        attributes(root, "*.txt filter=demo");
      })
    );
  });

  it("a filter pulled in by include.path from a file in the work tree", async () => {
    await expectNeutralized(
      changed((root, mark) => {
        write(root, "shared.gitconfig", `[filter "inc"]\n\tclean = "${mark.command("cat")}"\n`);
        git(root, "config", "include.path", "../shared.gitconfig");
        attributes(root, "*.txt filter=inc");
      })
    );
  });

  it("refuses the read when a filter name cannot be switched off", async () => {
    const mark = marker();
    const prepare = changed((root) => {
      git(root, "config", "filter.a=b.clean", mark.command("cat"));
      attributes(root, "*.txt filter=a=b");
    });
    const exposed = prepare(mark);
    const results = await readAll(exposed);
    expect(mark.ran()).toBe(false);
    expect(JSON.parse(results[2]!).error).toContain('filter named "a=b"');
    await plain(exposed, "diff");
    expect(mark.ran()).toBe(true);
  });

  it("diff.external", async () => {
    await expectNeutralized(
      changed((root, mark) => git(root, "config", "diff.external", mark.script()))
    );
  });

  it.each(["command", "textconv"])("diff.<driver>.%s", async (kind) => {
    await expectNeutralized(
      changed((root, mark) => {
        git(root, "config", `diff.demo.${kind}`, mark.script('cat "$1"'));
        attributes(root, "*.txt diff=demo");
      })
    );
  });

  it("gpg.program through log.showSignature", async () => {
    await expectNeutralized(
      (mark) => {
        const root = repository();
        const [head, message] = git(root, "cat-file", "commit", "HEAD").split("\n\n");
        const signature =
          "gpgsig -----BEGIN PGP SIGNATURE-----\n \n aW52ZW50ZWQ=\n -----END PGP SIGNATURE-----";
        writeFileSync(path.join(root, ".git/signed"), `${head}\n${signature}\n\n${message}`);
        const signed = git(root, "hash-object", "-t", "commit", "-w", ".git/signed").trim();
        git(root, "update-ref", "refs/heads/trunk", signed);
        git(root, "config", "log.showSignature", "true");
        git(root, "config", "gpg.program", mark.script("exit 1"));
        return root;
      },
      ["log"]
    );
  });
});

/** A gitlink with no `.gitmodules`: git still looks into it with its own config. */
function withSubmodule(configure: (sub: string, mark: Marker) => void, depth = 1) {
  return (mark: Marker): string => {
    const root = initRepository(makeTempDirSync("git-read-super-"));
    const chain = [root];
    for (let level = 0; level < depth; level += 1) {
      chain.push(initRepository(path.join(chain[level]!, "vendored")));
    }
    for (const dir of [...chain].reverse()) {
      write(dir, "notes.txt", "one\n");
      commitAll(dir, "add notes");
    }
    const inner = chain[depth]!;
    write(inner, "notes.txt", "two\n");
    configure(inner, mark);
    return root;
  };
}

describe("programs a submodule's config names", () => {
  const filter = (sub: string, mark: Marker): void => {
    git(sub, "config", "filter.deep.clean", mark.command("cat"));
    attributes(sub, "*.txt filter=deep");
  };

  it("filter in a submodule", async () => {
    await expectNeutralized(withSubmodule(filter));
  });

  it("filter in a submodule of a submodule", async () => {
    await expectNeutralized(withSubmodule(filter, 2));
  });

  it("core.fsmonitor in a submodule", async () => {
    await expectNeutralized(
      withSubmodule((sub, mark) => git(sub, "config", "core.fsmonitor", mark.script()))
    );
  });

  it("diff.external in a submodule, reached through diff.submodule=diff", async () => {
    await expectNeutralized(
      withSubmodule((sub, mark) => {
        git(sub, "config", "diff.external", mark.script());
        git(path.dirname(sub), "config", "diff.submodule", "diff");
      })
    );
  });
});

describe("settings the five reads never act on", () => {
  it.each([
    ["filter.<name>.smudge (no read checks a file out)", "filter.demo.smudge"],
    ["core.pager (no terminal)", "core.pager"],
    ["core.editor", "core.editor"],
    ["an alias (cannot shadow a builtin)", "alias.diff"]
  ])("%s", async (_name, key) => {
    const mark = marker();
    const prepare = changed((root) => {
      git(root, "config", key, key === "alias.diff" ? `!${mark.command()}` : mark.command("cat"));
      attributes(root, "*.txt filter=demo");
    });
    const root = prepare(mark);
    await plain(root, "diff");
    await plain(root, "log");
    await readAll(root);
    expect(mark.ran()).toBe(false);
  });
});

describe("the harness's host reads", () => {
  it.each([
    ["status", "--porcelain"],
    ["diff", "HEAD"]
  ])("git %s runs no accepted filter, in the repository or a submodule", async (...args) => {
    const mark = marker();
    const root = withSubmodule((sub) => {
      git(sub, "config", "filter.deep.clean", mark.command("cat"));
      attributes(sub, "*.txt filter=deep");
    })(mark);
    git(root, "config", "filter.demo.clean", mark.command("cat"));
    attributes(root, "*.txt filter=demo");
    write(root, "notes.txt", "two\n");
    expect((await hostGit(args, { cwd: root })).stdout).toContain("notes.txt");
    expect(mark.ran()).toBe(false);
  });
});

describe("ordinary repositories", () => {
  function ordinary(): string {
    const root = repository({
      "notes.txt": "one\n",
      "old name.txt": "a\nb\nc\nd\n",
      "gone.txt": "x\n",
      "Übersicht.md": "# one\n"
    });
    const sub = initRepository(path.join(root, "vendored"));
    write(sub, "lib.txt", "one\n");
    commitAll(sub, "add lib");
    commitAll(root, "add vendored");
    git(root, "mv", "old name.txt", "new name.txt");
    write(root, "notes.txt", "two\n");
    write(root, "Übersicht.md", "# two\n");
    write(root, "draft.txt", "new\n");
    write(sub, "lib.txt", "edited\n");
    git(root, "rm", "-q", "gone.txt");
    return root;
  }
  const names = (root: string, ...args: string[]): string[] =>
    git(root, ...args, "-z")
      .split("\0")
      .filter(Boolean);

  it("reports the status, diffs and log plain git reports", async () => {
    const root = ordinary();
    const status = JSON.parse(await gitStatus(root));
    expect(status).toEqual({
      success: true,
      currentBranch: "trunk",
      staged: names(root, "diff", "--cached", "--name-only"),
      unstaged: names(root, "diff", "--name-only"),
      untracked: names(root, "ls-files", "--others", "--exclude-standard")
    });
    expect(status.unstaged).toContain("vendored");
    for (const staged of [false, true]) {
      const cached = staged ? ["--cached"] : [];
      expect(JSON.parse(await gitDiff(root, { staged })).diff).toBe(
        git(root, "diff", ...cached, "-U3").trim()
      );
    }
    const log = JSON.parse(await gitLog(root, {}));
    expect(log.entries.map((e: { hash: string }) => e.hash)).toEqual(
      git(root, "log", "--format=%H").trim().split("\n")
    );
  });
});

describe("a filtered file (the LFS shape)", () => {
  /** The index holds the short form, the work tree the content, as after an LFS checkout. */
  function filtered(): string {
    const root = repository({ "plain.txt": "one\n" });
    git(root, "config", "filter.short.clean", "sed 's/.*/pointer/'");
    git(root, "config", "filter.short.required", "true");
    write(root, ".gitattributes", "*.bin filter=short\n");
    write(root, "asset.bin", "the real content\n");
    // Older than the index, so git trusts the timestamp instead of reading the file.
    touch(root, "asset.bin");
    commitAll(root, "add asset");
    return root;
  }

  it("stays unlisted while its timestamp matches the index", async () => {
    const root = filtered();
    expect(JSON.parse(await gitStatus(root)).unstaged).toEqual([]);
  });

  it("is listed, with the content against the short form, once git has to read it", async () => {
    const root = filtered();
    touch(root, "asset.bin");
    expect(git(root, "diff", "--name-only")).toBe("");
    const later = new Date("2002-03-04T05:06:07Z");
    utimesSync(path.join(root, "asset.bin"), later, later);
    expect(JSON.parse(await gitStatus(root)).unstaged).toEqual(["asset.bin"]);
    const { diff } = JSON.parse(await gitDiff(root, {}));
    expect(diff).toContain("-pointer");
    expect(diff).toContain("+the real content");
  });
});
