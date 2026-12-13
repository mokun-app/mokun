import { describe, expect, it } from "vitest";

import { mkdirSync, symlinkSync } from "node:fs";
import path from "node:path";
import { makeTempDirSync } from "@mokun/core/test-support";
import { isProvablyReadOnlyShellCommand, isReadOnlyWithinRoots } from "./shell-read-only.js";

describe("isProvablyReadOnlyShellCommand", () => {
  it("accepts inspect-only pipelines with descriptor / null redirects", () => {
    for (const command of [
      "ls -la",
      "git status && git diff --stat",
      "cat src/a.ts | grep foo 2>/dev/null",
      "find . -name '*.ts' | wc -l",
      "rg 'x > y' src 2>&1",
      "tree -L 2 src",
      "rg -n --hidden needle src"
    ]) {
      expect(isProvablyReadOnlyShellCommand(command), command).toBe(true);
    }
  });

  it("treats anything that may write as a mutation", () => {
    for (const command of [
      "ls > listing.txt",
      "sed -i 's/a/b/' f",
      "find . -name '*.tmp' -delete",
      "echo $(rm -rf x)",
      "git checkout main",
      "npm run build",
      "cat <<EOF > f",
      "xargs rm < list",
      "bash -c 'ls'"
    ]) {
      expect(isProvablyReadOnlyShellCommand(command), command).toBe(false);
    }
  });

  it("keeps the harmless spellings of the risky tools read-only", () => {
    for (const command of [
      "git grep -n needle",
      "git grep -in needle -- src",
      "git diff --no-ext-diff",
      "git diff --no-textconv HEAD~1",
      "git -C sub log --oneline",
      "git -C /tmp/fixture-repo log -3",
      "git --no-pager log",
      "git -P show HEAD",
      "git --no-optional-locks status",
      "git --git-dir=.git --work-tree=. status",
      "git --git-dir .git status",
      "git --no-replace-objects --literal-pathspecs ls-files",
      "git diff -- --ext-diff",
      "sort -u f",
      "sort -t, -k2,2 -n f",
      "rg needle",
      "ag needle",
      "find . -name x",
      "find . -name '-delete-me'",
      "LC_ALL=C sort f",
      "/bin/cat f",
      "/usr/bin/grep -n x f",
      "/opt/homebrew/bin/jq . f.json",
      "env LANG=C ls",
      "GIT_PAGER=cat git log",
      "PAGER=cat git log",
      "PAGER= git log",
      "LESS=-R git log",
      "CI=1 ls",
      "NODE_ENV=test ls",
      "GIT_TERMINAL_PROMPT=0 GIT_OPTIONAL_LOCKS=0 git status",
      "cat a 2>&1",
      "cat a >&2",
      "ls 2>&1 | wc -l",
      "git log -3 -- src/*.ts",
      "rg needle *.ts",
      "sort *.txt"
    ]) {
      expect(isProvablyReadOnlyShellCommand(command), command).toBe(true);
    }
  });

  it("refuses git global options that run or redirect code", () => {
    for (const command of [
      "git -c diff.external='tool --x' diff",
      "git -cdiff.external='tool --x' diff",
      "git -ccore.fsmonitor='tool' status",
      "git --config-env=core.pager=SOME_VAR log",
      "git -p log",
      "git --paginate log",
      "git --exec-path=./bin status",
      "git --exec-path status",
      "git --namespace=x status",
      "git -x status",
      "git $OPT status"
    ]) {
      expect(isProvablyReadOnlyShellCommand(command), command).toBe(false);
    }
  });

  it("refuses git options that spawn a pager, diff driver or write a file", () => {
    for (const command of [
      "git grep -O needle",
      "git grep -Ocurl needle",
      "git grep -nO needle",
      "git grep -qOcurl needle",
      "git grep --open-files-in-pager needle",
      "git grep --open-files-in-pager=less needle",
      "git grep --op=less needle",
      "git diff --ext-diff",
      "git diff --ext=1",
      "git log -p --ext-diff",
      "git show --textconv HEAD:f",
      "git diff --textc",
      "git cat-file --textconv HEAD:f",
      "git cat-file --filters HEAD:f",
      "git cat-file --fil HEAD:f",
      "git diff --output=out.patch",
      "git diff --out=out.patch"
    ]) {
      expect(isProvablyReadOnlyShellCommand(command), command).toBe(false);
    }
  });

  it("refuses sort, rg, ag, find and tree options that run a program or write a file", () => {
    for (const command of [
      "sort --compress-program=./z f",
      "sort --compress-program ./z f",
      "sort --compress=./z f",
      "sort --com=./z f",
      "sort -o out.txt in.txt",
      "sort -ofile in.txt",
      "sort -uo out.txt in.txt",
      "sort --output=out.txt in.txt",
      "sort --out=out.txt in.txt",
      "rg --pre ./filter.sh needle",
      "rg --pre=./filter.sh needle src",
      "rg --pre-glob '*.pdf' needle",
      "rg --hostname-bin=./h needle",
      "ag --pager './show' needle",
      "ag --pager=./show needle",
      "ag --pag=./show needle",
      "find . -exec ./run {} +",
      "find . -execdir ./run {} +",
      "find . -ok ./run {} +",
      "find . -okdir ./run {} +",
      "find . -fprint out.txt",
      "find . -fprintf out.txt %p",
      "find . -fls out.txt",
      "find . -delete",
      "tree -o listing.txt",
      "tree -ao listing.txt src",
      "tree --output=listing.txt",
      "file -C -m x",
      "file --compile -m x",
      "file --comp -m x",
      "cat a >&2out",
      "echo x >&1o",
      "sort $FLAGS f",
      'sort "$FLAGS" f',
      "rg $X needle",
      "git diff $OPT",
      "git log $REV",
      "find . $PRIMARY",
      "rg {--pre=./x,y} needle"
    ]) {
      expect(isProvablyReadOnlyShellCommand(command), command).toBe(false);
    }
  });

  it("refuses a command given as a path unless it is a system binary", () => {
    for (const command of [
      "./cat f",
      "/tmp/ls",
      "bin/jq . f.json",
      "../tools/rg needle",
      "~/bin/grep x f",
      "/usr/bin/../../tmp/ls",
      "/tmp/bin/cat f",
      "$HOME/bin/ls",
      "bash cat",
      "sh ls",
      "sudo cat f"
    ]) {
      expect(isProvablyReadOnlyShellCommand(command), command).toBe(false);
    }
  });

  it("refuses environment prefixes that change which program runs", () => {
    for (const command of [
      "PATH=./bin ls",
      "GIT_EXTERNAL_DIFF=./x git diff",
      "GIT_PAGER=./x git log",
      "LD_PRELOAD=./x.so ls",
      "GIT_PAGER=./x git log",
      "PAGER=less git log",
      "LESSOPEN='|./x %s' git log",
      "LESS=$(x) git log",
      "GIT_TERMINAL_PROMPT=1 git status",
      "RIPGREP_CONFIG_PATH=./rc rg x",
      "BASH_ENV=./x ls",
      "GIT_SSH_COMMAND=./x git log",
      "env DYLD_INSERT_LIBRARIES=./x.dylib ls"
    ]) {
      expect(isProvablyReadOnlyShellCommand(command), command).toBe(false);
    }
  });
});

describe("isReadOnlyWithinRoots", () => {
  const root = makeTempDirSync("ro-roots-");
  const outside = makeTempDirSync("ro-outside-");
  mkdirSync(path.join(root, "src"));
  symlinkSync(outside, path.join(root, "escape"));
  const within = (command: string) => isReadOnlyWithinRoots(command, [root]);

  it("proves a cd-prefixed chain of read-only commands that stays inside", () => {
    for (const command of [
      `cd ${root} && git status --short; ls | head -5`,
      `cd "${root}" && git log --oneline -5 && git diff --stat 2>/dev/null`,
      `cd ${path.join(root, "src")} && ls`,
      "ls src | head && git status",
      `git -C ${root} log --oneline`
    ]) {
      expect(within(command), command).toBe(true);
    }
  });

  it("still asks when a segment writes, redirects, escapes or substitutes", () => {
    for (const command of [
      `cd ${root} && git status; rm -r build`,
      `cd ${root} && ls > out.txt`,
      `cd ${root} && git commit -m x`,
      `cd ${outside} && ls`,
      `cd ${root}/.. && ls`,
      `cd ${root} && ls /etc`,
      `cd ${root} && cat ../secret`,
      `cd ${root} && ls $(pwd)`,
      `cd ${root} && ls ~`,
      `cd ${root} && wc -l < /etc/passwd`,
      "cd && ls",
      "cd ~ && ls",
      `cd ${root}/escape && ls`,
      `ls ${root}/escape`,
      `cd ${root} && git -C ${outside} log`,
      `cd ${root} && printenv`,
      "grep -f/etc/hosts x .",
      "rg -f/etc/hosts x",
      "cat esc*/s.txt",
      "cat escap[e]/s.txt",
      "ls */",
      "cd esc* && ls",
      "grep -R secret .",
      "grep -rRn secret .",
      "ls -LR .",
      "find . -L -name x",
      "rg --follow secret",
      "tree -l"
    ]) {
      expect(within(command), command).toBe(false);
    }
  });

  it("covers a granted folder besides the workspace", () => {
    expect(isReadOnlyWithinRoots(`cd ${outside} && ls`, [root, outside])).toBe(true);
    expect(isReadOnlyWithinRoots("ls", [])).toBe(false);
  });

  it("judges relative paths from the directory the shell starts in", () => {
    expect(isReadOnlyWithinRoots("ls", [root], path.join(root, "src"))).toBe(true);
    expect(isReadOnlyWithinRoots("ls ..", [root], path.join(root, "src"))).toBe(true);
    expect(isReadOnlyWithinRoots("ls", [root], outside)).toBe(false);
    expect(isReadOnlyWithinRoots("git status", [root], outside)).toBe(false);
    expect(isReadOnlyWithinRoots("ls ../..", [root], path.join(root, "src"))).toBe(false);
    expect(isReadOnlyWithinRoots("cd .. && ls", [root], path.join(root, "src"))).toBe(false);
  });
});
