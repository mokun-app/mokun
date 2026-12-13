import { describe, expect, it } from "vitest";

import { splitPureAndChain } from "./shell-and-chain.js";

describe("splitPureAndChain", () => {
  it("splits a straight && chain, keeping quoted operators and redirections", () => {
    expect(splitPureAndChain("mkdir -p /tmp/a && cd /tmp/a && make 2>&1")).toEqual([
      "mkdir -p /tmp/a",
      "cd /tmp/a",
      "make 2>&1"
    ]);
    expect(splitPureAndChain(`echo "a; b | c" && echo 'x && y'`)).toEqual([
      `echo "a; b | c"`,
      `echo 'x && y'`
    ]);
    expect(splitPureAndChain("run &> out.log && cat out.log")).toHaveLength(2);
  });

  it("refuses every other operator, group and substitution", () => {
    for (const command of [
      "a; b",
      "a\nb",
      "a || b",
      "a | b",
      "a & b",
      "a && b &",
      "(a && b)",
      "{ a; }",
      "a && $(b)",
      "a && `b`",
      "a && <(b)",
      "a && b # note",
      "a && b \\\nc",
      "a &&",
      "a && 'unbalanced"
    ]) {
      expect(splitPureAndChain(command), command).toBeNull();
    }
  });

  it("refuses control keywords, cwd-changing builtins and CDPATH", () => {
    for (const command of [
      "if true && cd /tmp",
      "while true && cd /tmp",
      "pushd /tmp && ls",
      "a && eval 'cd /tmp'",
      "a && source ./s.sh",
      "a && . ./s.sh",
      "a && exec ls",
      "builtin cd /tmp && ls",
      "command cd /tmp && ls",
      "X=1 eval ls && a",
      "export CDPATH=/home && cd x",
      "'e'val ls && a"
    ]) {
      expect(splitPureAndChain(command), command).toBeNull();
    }
  });
});
