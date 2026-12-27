import { describe, expect, it } from "vitest";

import { evaluatePermissionRules } from "./permission-rules.js";
import {
  exactShellRule,
  parsePermissionRule,
  permissionRuleIdentity
} from "./permission-rule-parse.js";

const allows = (rule: string, command: string): boolean => {
  const parsed = parsePermissionRule(rule, "allow", "session");
  return (
    parsed !== undefined &&
    evaluatePermissionRules([parsed], { toolName: "shell_exec", command }, "/work")?.decision ===
      "allow"
  );
};

describe("exactShellRule", () => {
  it("round-trips: the rule allows that command and nothing broader", () => {
    for (const command of [
      "rm -rf build/*",
      "git add *",
      "ls:*",
      "echo 'a  b'",
      "grep -r foo src/",
      "echo a\\*"
    ]) {
      const rule = exactShellRule(command)!;
      expect(rule, command).toBeDefined();
      expect(allows(rule, command), command).toBe(true);
    }
  });

  it("does not turn a literal star into a wildcard or a prefix", () => {
    const rule = exactShellRule("rm -rf build/*")!;
    expect(allows(rule, "rm -rf build/cache")).toBe(false);
    expect(allows(rule, "rm -rf build/ && rm -rf /")).toBe(false);
    const add = exactShellRule("git add *")!;
    expect(allows(add, "git add secrets.env")).toBe(false);
    expect(allows(add, "git add *")).toBe(true);
    expect(allows(exactShellRule("ls:*")!, "ls -la")).toBe(false);
  });

  it("names no rule for a command no single rule can grant", () => {
    expect(exactShellRule("   ")).toBeUndefined();
    expect(exactShellRule("make build && make test")).toBeUndefined();
    expect(exactShellRule("make build\nmake test")).toBeUndefined();
    expect(exactShellRule("echo hi > out.txt")).toBeUndefined();
    expect(exactShellRule("echo $(whoami)")).toBeUndefined();
  });
});

describe("permissionRuleIdentity", () => {
  it("treats spellings of one rule as one and a literal star as another rule", () => {
    expect(permissionRuleIdentity("Bash(git :*)")).toBe(permissionRuleIdentity("Bash(git:*)"));
    expect(permissionRuleIdentity("bash(git  status)")).toBe(
      permissionRuleIdentity("Bash(git status)")
    );
    expect(permissionRuleIdentity("Bash(git add \\*)")).not.toBe(
      permissionRuleIdentity("Bash(git add *)")
    );
    expect(permissionRuleIdentity("Bash(git:*)")).not.toBe(permissionRuleIdentity("Bash(git)"));
  });

  it("falls back to the trimmed text for an unreadable rule", () => {
    expect(permissionRuleIdentity("  nonsense! ")).toBe("nonsense!");
  });
});
