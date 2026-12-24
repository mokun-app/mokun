import { symlinkSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { describe, expect, it } from "vitest";

import {
  commandContainsNestedShellExecution,
  expandShellCommandSegments,
  expandShellPath,
  resolveContainedWorkingDirectory,
  segmentContainsNestedShellExecution,
  shellCommandHasUnbalancedQuotes,
  splitShellCommandSegments
} from "./shell-command-segments.js";

describe("shell-command-segments security", () => {
  it("detects command substitution and backticks", () => {
    expect(segmentContainsNestedShellExecution("cat $(rm -rf /)")).toBe(true);
    expect(segmentContainsNestedShellExecution("echo `whoami`")).toBe(true);
    expect(segmentContainsNestedShellExecution("diff <(ls) out.txt")).toBe(true);
    expect(segmentContainsNestedShellExecution("(cd /tmp && ls)")).toBe(true);
  });

  it("ignores substitution inside single quotes", () => {
    expect(segmentContainsNestedShellExecution("echo '$(not executed)'")).toBe(false);
  });

  it("does not mistake quoted JavaScript regex groups for process substitution", () => {
    expect(
      segmentContainsNestedShellExecution(
        `node -e "const m=html.match(/<script>([\\s\\S]*?)<\\/script>/);"`
      )
    ).toBe(false);
    expect(segmentContainsNestedShellExecution(`echo "$(whoami)"`)).toBe(true);
    expect(segmentContainsNestedShellExecution(`echo "\`whoami\`"`)).toBe(true);
  });

  it("flags compound commands when any segment nests execution", () => {
    expect(commandContainsNestedShellExecution("cd /tmp && cat $(id)")).toBe(true);
    expect(splitShellCommandSegments("cd /tmp && ls")).toHaveLength(2);
    expect(commandContainsNestedShellExecution("cd /tmp && ls")).toBe(false);
  });

  it("can keep pipelines intact for display while still splitting for security", () => {
    const pipeline = "cat a.txt | grep x | sort";
    expect(splitShellCommandSegments(pipeline)).toEqual(["cat a.txt", "grep x", "sort"]);
    expect(splitShellCommandSegments(pipeline, { splitPipes: false })).toEqual([pipeline]);
  });

  it("does not split fd redirections like 2>&1", () => {
    const cmd = "cd /tmp/deck && python3 scripts/build_deck.py out.html 2>&1 | tail -20";
    expect(splitShellCommandSegments(cmd, { splitPipes: false })).toEqual([
      "cd /tmp/deck",
      "python3 scripts/build_deck.py out.html 2>&1 | tail -20"
    ]);
    expect(splitShellCommandSegments(cmd)).toEqual([
      "cd /tmp/deck",
      "python3 scripts/build_deck.py out.html 2>&1",
      "tail -20"
    ]);
    expect(splitShellCommandSegments("echo hi >&2")).toEqual(["echo hi >&2"]);
    expect(splitShellCommandSegments("echo hi &> /tmp/out")).toEqual(["echo hi &> /tmp/out"]);
  });

  it("still treats trailing background & as a chain break", () => {
    expect(splitShellCommandSegments("sleep 1 & echo done")).toEqual(["sleep 1", "echo done"]);
  });

  it("treats a backslash inside single quotes as literal", () => {
    const command = "echo 'x\\' ; git push origin main #'";
    expect(splitShellCommandSegments(command)).toEqual(["echo 'x\\'", "git push origin main"]);
    expect(shellCommandHasUnbalancedQuotes(command)).toBe(false);
  });

  it("drops # comments up to the newline, which still splits", () => {
    const command = "echo hi #'\nrm -rf ~\n#'";
    expect(splitShellCommandSegments(command)).toEqual(["echo hi", "rm -rf ~"]);
    expect(shellCommandHasUnbalancedQuotes(command)).toBe(false);
    expect(splitShellCommandSegments("ls;# note ' here\npwd")).toEqual(["ls", "pwd"]);
  });

  it("keeps # that does not begin a word", () => {
    expect(splitShellCommandSegments("echo a#b ${#x} $# \\#c")).toEqual(["echo a#b ${#x} $# \\#c"]);
    expect(splitShellCommandSegments("echo '# not; a comment' \"#; nope\"")).toEqual([
      "echo '# not; a comment' \"#; nope\""
    ]);
  });

  it("keeps legitimate quoting intact", () => {
    expect(splitShellCommandSegments("echo 'a;b'")).toEqual(["echo 'a;b'"]);
    expect(splitShellCommandSegments('echo "a\\"b"; ls')).toEqual(['echo "a\\"b"', "ls"]);
    expect(shellCommandHasUnbalancedQuotes("echo 'a;b'")).toBe(false);
    expect(shellCommandHasUnbalancedQuotes('echo "a\\"b"; ls')).toBe(false);
  });

  it("reads $'…' as a quote in which a backslash escapes", () => {
    expect(splitShellCommandSegments("echo $'a\\'b' ; rm -rf ~")).toEqual([
      "echo $'a\\'b'",
      "rm -rf ~"
    ]);
    expect(shellCommandHasUnbalancedQuotes("echo $'a\\'b'")).toBe(false);
    // An escaped `$` does not start one.
    expect(shellCommandHasUnbalancedQuotes("echo \\$'a\\'")).toBe(false);
  });

  it("keeps heredoc bodies as raw lines, ending on the delimiter", () => {
    expect(splitShellCommandSegments("cat <<EOF\nit's # not a comment\nEOF\nrm -rf ~")).toEqual([
      "cat <<EOF",
      "rm -rf ~"
    ]);
    expect(
      splitShellCommandSegments("cat <<EOF\nit's # not a comment\nEOF\nrm -rf ~", {
        heredocBodies: "all"
      })
    ).toEqual(["cat <<EOF", "it's # not a comment", "rm -rf ~"]);
    expect(splitShellCommandSegments("cat <<-'END' > out\n\tx 'y\n\tEND\nls")).toEqual([
      "cat <<-'END' > out",
      "ls"
    ]);
    expect(shellCommandHasUnbalancedQuotes("cat <<EOF\nit's\nEOF")).toBe(false);
    expect(splitShellCommandSegments("bash <<EOF\nrm -rf ~\nEOF")).toEqual([
      "bash <<EOF",
      "rm -rf ~"
    ]);
  });

  it("does not take a here-string or an arithmetic shift for a heredoc", () => {
    expect(splitShellCommandSegments("cat <<< 'x'\nls")).toEqual(["cat <<< 'x'", "ls"]);
    expect(splitShellCommandSegments("x=$((1<<2))\necho 'a;b'")).toEqual([
      "x=$((1<<2))",
      "echo 'a;b'"
    ]);
  });

  it("sees substitution behind an escaped quote or inside a $'…' neighbour", () => {
    expect(segmentContainsNestedShellExecution("echo \\'$(rm -rf ~)")).toBe(true);
    expect(segmentContainsNestedShellExecution("echo $'\\'' $(rm -rf ~)")).toBe(true);
    expect(segmentContainsNestedShellExecution('echo "\\$(not run)"')).toBe(false);
    expect(segmentContainsNestedShellExecution("echo $'$(not run)'")).toBe(false);
  });

  it("reports a quote left open at the end of the line", () => {
    expect(shellCommandHasUnbalancedQuotes("echo 'x ; rm -rf ~")).toBe(true);
    expect(shellCommandHasUnbalancedQuotes('echo "a\\"')).toBe(true);
    expect(shellCommandHasUnbalancedQuotes("echo 'a\\'b'")).toBe(true);
  });
});

describe("resolveContainedWorkingDirectory", () => {
  it("defaults to the workspace root", () => {
    expect(resolveContainedWorkingDirectory("/tmp/ws", undefined)).toEqual({
      ok: true,
      cwd: "/tmp/ws"
    });
  });

  it("accepts a workspace-relative subdirectory", () => {
    expect(resolveContainedWorkingDirectory("/tmp/ws", "src")).toEqual({
      ok: true,
      cwd: "/tmp/ws/src"
    });
  });

  it("refuses paths outside the workspace", () => {
    const result = resolveContainedWorkingDirectory("/tmp/ws", "/etc");
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toMatch(/inside the workspace/);
      // [BLOCKED:] so the tool card shows it as a policy refusal.
      expect(result.error).toMatch(/^\[BLOCKED: working_directory\]/);
    }
  });

  it("refuses a directory that leaves the workspace through a symlink", () => {
    const root = makeTempDirSync("mokun-cwd-root-");
    const elsewhere = makeTempDirSync("mokun-cwd-elsewhere-");
    symlinkSync(elsewhere, path.join(root, "linked"));
    expect(resolveContainedWorkingDirectory(root, "linked").ok).toBe(false);
    expect(resolveContainedWorkingDirectory(root, "linked/deeper").ok).toBe(false);
    expect(resolveContainedWorkingDirectory(root, "fresh").ok).toBe(true);
  });

  it("does not over-block when a write root carries a trailing separator", () => {
    const root = makeTempDirSync("mokun-cwd-root-");
    const folder = makeTempDirSync("mokun-cwd-folder-");
    expect(
      resolveContainedWorkingDirectory(root, path.join(folder, "sub"), [`${folder}/`]).ok
    ).toBe(true);
  });
});

describe("expandShellPath", () => {
  it("expands ~ and $HOME to the home folder, quoted or not", () => {
    const home = os.homedir();
    expect(expandShellPath("~")).toBe(home);
    expect(expandShellPath("$HOME")).toBe(home);
    expect(expandShellPath("~/a/b")).toBe(path.join(home, "a/b"));
    expect(expandShellPath('"$HOME/a"')).toBe(path.join(home, "a"));
    expect(expandShellPath("'~/a'")).toBe(path.join(home, "a"));
  });

  it("leaves other spellings alone", () => {
    expect(expandShellPath("$HOMEWORK/a")).toBe("$HOMEWORK/a");
    expect(expandShellPath("~user/a")).toBe("~user/a");
    expect(expandShellPath("src/a.ts")).toBe("src/a.ts");
  });
});

describe("here-document bodies", () => {
  const html = "cd /tmp && cat > x.html <<'E'\n<!DOCTYPE html>\n<div>hi</div>\nE\nopen x.html";

  it("are data of the command that receives them, not segments", () => {
    expect(splitShellCommandSegments(html)).toEqual(["cd /tmp", "cat > x.html", "open x.html"]);
    expect(splitShellCommandSegments("python3 - <<'P'\nimport os\nP")).toEqual(["python3 - <<'P'"]);
  });

  it("are commands when a shell reads them", () => {
    for (const command of [
      "bash <<'E'\nrm -rf build\nE",
      "cat <<'E' | sh\nrm -rf build\nE",
      "sudo env X=1 zsh <<E\nrm -rf build\nE"
    ]) {
      expect(splitShellCommandSegments(command), command).toContain("rm -rf build");
    }
  });

  it("stay visible to classifiers that ask for every line", () => {
    expect(splitShellCommandSegments(html, { heredocBodies: "all" })).toContain("<div>hi</div>");
    expect(expandShellCommandSegments("python3 - <<'P'\nimport os\nP")).toContain("import os");
  });
});
