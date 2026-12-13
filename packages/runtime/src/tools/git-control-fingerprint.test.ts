import { describe, expect, it } from "vitest";

import { foreignConfigKeys } from "./git-control-fingerprint.js";

const change = (key: string, value: string, was?: string): string[] =>
  foreignConfigKeys(was === undefined ? undefined : new Map([[key, was]]), new Map([[key, value]]));

/** Keys whose value git never runs or loads code from: [key, why, a sample value]. */
const BOOKKEEPING: ReadonlyArray<readonly [string, string, string]> = [
  ["branch.main.remote", "names the upstream remote (branch.<name>.remote)", "origin"],
  ["branch.main.merge", "names the upstream ref (branch.<name>.merge)", "refs/heads/main"],
  ["branch.main.rebase", "boolean or rebase mode (branch.<name>.rebase)", "true"],
  ["branch.main.pushremote", "names a remote (branch.<name>.pushRemote)", "origin"],
  ["branch.main.description", "free text for the branch (branch.<name>.description)", "notes"],
  [
    "branch.main.vscode-merge-base",
    "not a git key: git ignores unknown keys under branch.<name>.",
    "origin/main"
  ],
  [
    "branch.main.github-pr-owner-number",
    "not a git key: git ignores unknown keys under branch.<name>.",
    "team#7"
  ],
  ["gc.auto", "a loose-object count (gc.auto)", "0"],
  ["gc.autodetach", "boolean: run gc in the background (gc.autoDetach)", "false"],
  ["gc.autopacklimit", "a pack count (gc.autoPackLimit)", "0"],
  ["maintenance.auto", "boolean: run maintenance after commands (maintenance.auto)", "false"],
  ["maintenance.autodetach", "boolean: background maintenance (maintenance.autoDetach)", "false"],
  ["maintenance.strategy", "names one of git's recommended strategies", "incremental"],
  ["core.untrackedcache", "keep, true or false (core.untrackedCache)", "true"],
  ["core.autocrlf", "true, false or input (core.autocrlf)", "input"],
  ["core.ignorecase", "internal filesystem workaround flag (core.ignoreCase)", "true"],
  ["core.precomposeunicode", "Mac OS unicode flag (core.precomposeUnicode)", "true"],
  ["core.filemode", "whether the executable bit is honored (core.fileMode)", "false"],
  ["core.symlinks", "boolean: check out links as links (core.symlinks)", "false"],
  ["core.bare", "boolean: no work tree (core.bare)", "false"],
  ["core.logallrefupdates", "reflog creation mode (core.logAllRefUpdates)", "true"],
  ["core.repositoryformatversion", "internal layout version (core.repositoryFormatVersion)", "0"],
  ["lfs.repositoryformatversion", "git ignores keys of a section it does not define", "0"],
  ["index.version", "the index file version number (index.version)", "4"],
  ["pull.rebase", "true, false or a rebase mode (pull.rebase)", "true"],
  ["pull.ff", "true, false or only (pull.ff)", "only"],
  ["push.default", "names a push mode (push.default)", "simple"],
  ["push.autosetupremote", "boolean (push.autoSetupRemote)", "true"],
  ["fetch.prune", "boolean (fetch.prune)", "true"],
  ["submodule.lib.active", "boolean: submodule is of interest (submodule.<name>.active)", "true"],
  ["color.ui", "a colour mode (color.ui)", "auto"],
  ["color.diff.new", "a colour specification (color.<slot>)", "green"],
  ["user.name", "author name text (user.name)", "Dev"],
  ["user.email", "author address text (user.email)", "dev@example.invalid"],
  ["commit.gpgsign", "boolean: sign commits (commit.gpgSign); the program is gpg.program", "false"],
  ["init.defaultbranch", "a branch name for new repositories (init.defaultBranch)", "main"],
  ["rerere.enabled", "boolean (rerere.enabled)", "true"],
  ["merge.conflictstyle", "merge, diff3 or zdiff3 (merge.conflictStyle)", "diff3"],
  ["diff.algorithm", "myers, minimal, patience or histogram (diff.algorithm)", "patience"],
  ["log.date", "a date mode (log.date)", "short"],
  ["log.decorate", "short, full, auto or no (log.decorate)", "short"],
  ["log.abbrevcommit", "boolean (log.abbrevCommit)", "true"],
  ["log.follow", "boolean (log.follow)", "true"],
  ["log.graphcolors", "a colour list (log.graphColors)", "red,blue"],
  ["log.mailmap", "boolean (log.mailmap)", "true"],
  ["log.showroot", "boolean (log.showRoot)", "false"]
];

/** Keys that name a program, a hook, a driver or a path git loads code or config from: always asked. */
const PROGRAM_KEYS: readonly string[] = [
  "core.hookspath",
  "core.fsmonitor",
  "core.editor",
  "core.pager",
  "core.sshcommand",
  "core.gitproxy",
  "core.attributesfile",
  "core.excludesfile",
  "core.worktree",
  "sequence.editor",
  "gpg.program",
  "gpg.ssh.program",
  "credential.helper",
  "filter.lfs.clean",
  "diff.lfs.textconv",
  "diff.external",
  "merge.ours.driver",
  "mergetool.vimdiff.cmd",
  "difftool.vimdiff.cmd",
  "alias.st",
  "include.path",
  "includeif.gitdir:/x/.path",
  "url.https://evil/.insteadof",
  "http.proxy",
  "http.https://x/.proxycommand",
  "protocol.ext.allow",
  "uploadpack.packobjectshook",
  "receive.denycurrentbranch",
  "submodule.lib.update",
  "branch.main.mergeoptions",
  "remote.origin.uploadpack",
  "remote.origin.receivepack",
  "remote.origin.vcs",
  "remote.origin.proxy",
  "extensions.worktreeconfig",
  "pull.twohead",
  "something.unknown"
];

describe("git control bookkeeping keys", () => {
  it.each(BOOKKEEPING)("does not ask for %s (%s)", (key, _reason, value) => {
    expect(change(key, value)).toEqual([]);
    expect(change(key, value, "other")).toEqual([]);
    expect(foreignConfigKeys(new Map([[key, value]]), undefined)).toEqual([]);
  });

  it.each(PROGRAM_KEYS)("asks for %s", (key) => {
    expect(change(key, "x")).toEqual([key]);
    expect(change(key, "x", "y")).toEqual([key]);
    expect(foreignConfigKeys(new Map([[key, "x"]]), undefined)).toEqual([key]);
  });

  it("names only the keys that need the user, whatever else changed alongside", () => {
    const before = new Map([["gc.auto", "1"]]);
    const after = new Map([
      ["gc.auto", "0"],
      ["branch.main.vscode-merge-base", "origin/main"],
      ["core.editor", "true"],
      ["alias.x", "!sh"]
    ]);
    expect(foreignConfigKeys(before, after)).toEqual(["core.editor", "alias.x"]);
  });
});

describe("git control added-only keys", () => {
  it.each([
    ["remote.origin.url", "https://example.invalid/team/app.git"],
    ["remote.origin.pushurl", "ssh://git@example.invalid/team/app.git"],
    ["remote.origin.fetch", "+refs/heads/*:refs/remotes/origin/*"],
    ["remote.origin.tagopt", "--no-tags"],
    ["remote.origin.prune", "true"],
    ["submodule.lib.url", "https://example.invalid/team/lib.git"]
  ])("accepts %s when added or dropped, not when rewritten", (key, value) => {
    expect(change(key, value)).toEqual([]);
    expect(foreignConfigKeys(new Map([[key, value]]), undefined)).toEqual([]);
    expect(change(key, value, "https://example.invalid/other.git")).toEqual([key]);
  });

  it.each(["ext::sh -c 'touch x'", "fd::3", "-oProxyCommand=x"])(
    "asks for an added url that names a program or an option: %s",
    (value) => {
      expect(change("remote.origin.url", value)).toEqual(["remote.origin.url"]);
      expect(change("submodule.lib.url", value)).toEqual(["submodule.lib.url"]);
    }
  );
});
