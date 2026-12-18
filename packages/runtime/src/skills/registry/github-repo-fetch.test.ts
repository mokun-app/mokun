import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { opClass, sharedLatencyModel } from "../../utils/learned-deadline.js";
import {
  gitRunner,
  fetchGitHubRepo,
  parseGitHubRepoSource,
  parseLsRemote,
  resolveTreeRef,
  type GitRunner
} from "./github-repo-fetch.js";

describe("parseGitHubRepoSource", () => {
  it("accepts full URLs, host-less and owner/repo shorthands", () => {
    for (const input of [
      "https://github.com/acme/kit",
      "https://github.com/acme/kit.git",
      "github.com/acme/kit/",
      "acme/kit",
      "https://github.com/acme/kit?tab=readme-ov-file#install"
    ]) {
      expect(parseGitHubRepoSource(input)).toEqual({
        owner: "acme",
        repo: "kit",
        repoUrl: "https://github.com/acme/kit.git",
        treeSegments: []
      });
    }
  });

  it("keeps every segment after tree/blob for later ref disambiguation", () => {
    expect(
      parseGitHubRepoSource("https://github.com/acme/kit/tree/release/v1/plugins/kit")?.treeSegments
    ).toEqual(["release", "v1", "plugins", "kit"]);
    expect(
      parseGitHubRepoSource("https://github.com/acme/kit/blob/main/SKILL.md")?.treeSegments
    ).toEqual(["main", "SKILL.md"]);
  });

  it("rejects other hosts, other GitHub pages and escaping paths", () => {
    expect(parseGitHubRepoSource("https://gitlab.com/acme/kit")).toBeNull();
    expect(parseGitHubRepoSource("https://github.com/acme")).toBeNull();
    expect(parseGitHubRepoSource("https://github.com/acme/kit/pulls")).toBeNull();
    expect(parseGitHubRepoSource("https://github.com/acme/kit/tree/main/../x")).toBeNull();
    // A malformed percent escape is not a source, never a thrown URIError.
    expect(parseGitHubRepoSource("https://github.com/acme/kit/tree/main/%E0%A4%A")).toBeNull();
    expect(parseGitHubRepoSource("https://github.com/acme/kit/tree/main/%zz")).toBeNull();
  });
});

describe("resolveTreeRef", () => {
  const refs = parseLsRemote(
    [
      "ref: refs/heads/main\tHEAD",
      `${"a".repeat(40)}\tHEAD`,
      `${"a".repeat(40)}\trefs/heads/main`,
      `${"b".repeat(40)}\trefs/heads/release/v1`,
      `${"c".repeat(40)}\trefs/tags/v2.0.0`,
      `${"d".repeat(40)}\trefs/tags/v2.0.0^{}`
    ].join("\n")
  );

  it("reads branch, tag and default-branch names from ls-remote", () => {
    expect([...refs.names].sort()).toEqual(["main", "release/v1", "v2.0.0"]);
    expect(refs.head).toBe("main");
  });

  it("splits a slashed branch from the plugin directory", () => {
    expect(resolveTreeRef(["release", "v1", "plugins", "kit"], refs)).toEqual({
      ref: "release/v1",
      dir: "plugins/kit",
      isCommit: false
    });
    expect(resolveTreeRef(["v2.0.0"], refs)).toEqual({ ref: "v2.0.0", dir: "", isCommit: false });
    expect(resolveTreeRef([], refs)).toEqual({ ref: "main", dir: "", isCommit: false });
  });

  it("falls back to a leading commit hash and refuses unknown refs", () => {
    expect(resolveTreeRef(["0123abcd", "plugins"], refs)).toEqual({
      ref: "0123abcd",
      dir: "plugins",
      isCommit: true
    });
    expect(resolveTreeRef(["nope", "plugins"], refs)).toBeNull();
  });
});

function git(cwd: string, ...args: string[]): string {
  return execFileSync(
    "git",
    [
      "-c",
      "user.email=t@example.com",
      "-c",
      "user.name=t",
      "-c",
      "init.defaultBranch=main",
      ...args
    ],
    { cwd, encoding: "utf8" }
  );
}

/** A local repository standing in for github.com/acme/kit — no network. */
function localRepo(): { runner: GitRunner; repo: string } {
  const repo = makeTempDirSync("mokun-gh-fixture-");
  git(repo, "init", "-q");
  writeFileSync(path.join(repo, "README.md"), "main\n");
  git(repo, "add", ".");
  git(repo, "commit", "-q", "-m", "main");
  git(repo, "checkout", "-q", "-b", "release/v1");
  mkdirSync(path.join(repo, "plugins", "kit"), { recursive: true });
  writeFileSync(path.join(repo, "plugins", "kit", "marker.txt"), "release\n");
  git(repo, "add", ".");
  git(repo, "commit", "-q", "-m", "release");
  git(repo, "checkout", "-q", "main");
  const remote = "https://github.com/acme/kit.git";
  const local = gitRunner({ allowLocalFile: true });
  const runner: GitRunner = (args, cwd) =>
    local(
      args.map((arg) => (arg === remote ? `file://${repo}` : arg)),
      cwd
    );
  return { runner, repo };
}

describe("fetchGitHubRepo (local repository, no network)", () => {
  it("clones the disambiguated branch and reports dir and commit", async () => {
    const { runner, repo } = localRepo();
    const fetched = await fetchGitHubRepo(
      "https://github.com/acme/kit/tree/release/v1/plugins/kit",
      {
        git: runner
      }
    );
    expect(fetched.ref).toBe("release/v1");
    expect(fetched.dir).toBe("plugins/kit");
    expect(readFileSync(path.join(fetched.sourceDir, "marker.txt"), "utf8")).toBe("release\n");
    expect(fetched.commit).toBe(git(repo, "rev-parse", "release/v1").trim());
  });

  it("uses the default branch for a bare repository URL", async () => {
    const { runner } = localRepo();
    const fetched = await fetchGitHubRepo("acme/kit", { git: runner });
    expect(fetched.ref).toBe("main");
    expect(existsSync(path.join(fetched.cloneDir, "README.md"))).toBe(true);
    expect(existsSync(path.join(fetched.cloneDir, "plugins"))).toBe(false);
  });

  it("names the missing ref instead of cloning something else", async () => {
    const { runner } = localRepo();
    await expect(
      fetchGitHubRepo("https://github.com/acme/kit/tree/nope/plugins", { git: runner })
    ).rejects.toThrow(/No branch or tag/);
  });
});

describe("gitRunner deadline", () => {
  it("reports each call to the learned class of its git verb", async () => {
    const runner = gitRunner({ allowLocalFile: true });
    const key = opClass("git", "skill-version");
    const before = sharedLatencyModel().worstCaseMs(key);
    await runner(["version"]);
    expect(before).toBeUndefined();
    expect(sharedLatencyModel().worstCaseMs(key)).toBeGreaterThan(0);
  });
});

describe("parseGitHubRepoSource trailing slashes", () => {
  it("drops trailing slashes, also 100 KB of them", () => {
    expect(parseGitHubRepoSource("https://github.com/o/r///")).toEqual(
      parseGitHubRepoSource("https://github.com/o/r")
    );
    expect(parseGitHubRepoSource(`o/r${"/".repeat(100_000)}`)).toEqual(
      parseGitHubRepoSource("o/r")
    );
  });
});
