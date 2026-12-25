import { describe, expect, it } from "vitest";

import { shellCommandMatchesRestrictiveRule } from "../../permissions/shell-rule-match.js";
import { withoutGlobalOptions } from "./shell-global-options.js";
import { classifyShellSafety } from "../../tools/shell/shell-safety-policy.js";

/** Spellings of git's global options in front of the subcommand. */
const GIT_GLOBALS = [
  "",
  "-C . ",
  "-C sub/dir ",
  "-c k=v ",
  "-c core.pager=cat -C . ",
  "--no-pager ",
  "-P --git-dir=.git ",
  "--git-dir .git --work-tree . ",
  "--exec-path=/x --bare ",
  "--namespace ns --no-optional-locks "
];

const GIT_DESTRUCTIVE = [
  "reset --hard HEAD~3",
  "clean -fdx",
  "clean --force -d",
  "push --force origin main",
  "push -f origin main",
  "push origin main -fu",
  "push origin +main",
  "push --delete origin topic",
  "push --mirror backup",
  "push origin :topic",
  "checkout .",
  "checkout -- .",
  "restore .",
  "restore --worktree --staged .",
  "filter-branch --all"
];

describe("destructive git × global option spellings", () => {
  for (const globals of GIT_GLOBALS) {
    for (const rest of GIT_DESTRUCTIVE) {
      const command = `git ${globals}${rest}`;
      it(command, () => {
        expect(classifyShellSafety(command, "/work").level).toBe("destructive");
      });
    }
  }

  it("keeps harmless git commands unflagged behind globals", () => {
    for (const rest of [
      "push -u origin feat",
      "push origin feat --force-with-lease",
      "restore --staged .",
      "checkout main",
      "clean -n",
      "clean -nfd",
      "clean --dry-run --force",
      "status"
    ]) {
      expect(classifyShellSafety(`git -C . ${rest}`, "/work").level).toBe("none");
    }
  });
});

describe("destructive commands inside a quoted nested command", () => {
  it.each([
    'ssh host "git push -f"',
    "su -c 'git reset --hard'",
    'kubectl exec pod -- sh -c "git reset --hard"',
    "sh -c \"ssh host 'git clean -fd'\"",
    "ssh host 'find /srv -name x -delete'",
    'sh -c "git reset --hard"',
    'kubectl exec p -- sh -c "git clean -fdx"',
    'ssh h "git push -f"',
    "docker exec c sh -c 'git clean -fdx'",
    "script -qc 'git push -f' /dev/null"
  ])("flags %s", (command) => {
    expect(classifyShellSafety(command, "/work").level).toBe("destructive");
  });
  it.each(['ssh host "git status"', 'sh -c "git clean -nfd"', "ssh host 'find . -name x'"])(
    "does not flag %s",
    (command) => {
      expect(classifyShellSafety(command, "/work").level).toBe("none");
    }
  );
});

describe("prose in quotes is an argument, not a command", () => {
  it.each([
    'git commit -m "docs: never run git push --force here"',
    'gh pr create --body "avoid git reset --hard"',
    'grep -rn "git reset --hard" docs',
    'echo "find . -delete"'
  ])("does not flag %s", (command) => {
    expect(classifyShellSafety(command, "/work").level).toBe("none");
  });
});

describe("find removing what it matches", () => {
  it.each([
    "find . -name '*.tmp' -delete",
    "find . -type f -exec rm {} ;",
    "find . -execdir rm -f {} +",
    "find / -ok shred {} ;"
  ])("flags %s", (command) => {
    expect(classifyShellSafety(command, "/work").level).toBe("destructive");
  });
  it("does not flag a read-only exec", () => {
    expect(classifyShellSafety("find . -exec grep -l x {} ;", "/work").level).toBe("none");
  });
});

describe("deny rules × global option spellings", () => {
  const RULES: Array<{ rule: string; commands: string[] }> = [
    { rule: "git push", commands: ["git push origin", "git push"] },
    { rule: "npm publish", commands: ["npm publish"] },
    { rule: "kubectl delete", commands: ["kubectl delete pod x"] },
    { rule: "docker rm", commands: ["docker rm x"] },
    { rule: "gh pr", commands: ["gh pr merge 3"] }
  ];
  const GLOBALS: Record<string, string[]> = {
    git: GIT_GLOBALS.filter(Boolean),
    npm: ["--prefix sub ", "-C sub ", "--silent ", "--registry http://r.test "],
    kubectl: ["--context c ", "-n prod ", "--namespace=prod ", "--kubeconfig k "],
    docker: ["-H tcp://h:1 ", "--context c ", "--debug "],
    gh: ["-R o/r ", "--repo o/r "]
  };
  for (const { rule, commands } of RULES) {
    for (const command of commands) {
      const [program, ...rest] = command.split(" ");
      for (const globals of ["", ...(GLOBALS[program!] ?? [])]) {
        const spelled = `${program} ${globals}${rest.join(" ")}`;
        it(`${rule}:* matches ${spelled}`, () => {
          expect(
            shellCommandMatchesRestrictiveRule(spelled, { value: rule, prefix: true }, "linux")
          ).toBe(true);
        });
      }
    }
  }

  it("does not match a different subcommand behind globals", () => {
    expect(
      shellCommandMatchesRestrictiveRule(
        "git -C . pull",
        { value: "git push", prefix: true },
        "linux"
      )
    ).toBe(false);
  });
});

describe("withoutGlobalOptions", () => {
  it("stops at an option it does not know", () => {
    expect(withoutGlobalOptions(["git", "--unknown", "push"])).toEqual([
      "git",
      "--unknown",
      "push"
    ]);
  });
  it("leaves other programs alone", () => {
    expect(withoutGlobalOptions(["ls", "-C", "x"])).toEqual(["ls", "-C", "x"]);
  });
});
