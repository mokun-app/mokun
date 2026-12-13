import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";

import { resolveSkillHookCommand, type SkillHookPathValues } from "./skill-hook-command.js";

const NASTY = `/tmp/a b/"q" $HOME \`x\` \\z`;
const VALUES: SkillHookPathValues = {
  CLAUDE_SKILL_DIR: NASTY,
  CLAUDE_PLUGIN_ROOT: "/root dir",
  CLAUDE_PLUGIN_DATA: "/data dir",
  CLAUDE_PROJECT_DIR: "/proj dir"
};

function resolved(command: string, values: SkillHookPathValues = VALUES): string {
  const result = resolveSkillHookCommand(command, values);
  if (!result.ok) throw new Error(result.reason);
  return result.command;
}

/** Words `/bin/sh` produces for `command` (printed one per line by printf). */
function shellWords(command: string): string[] {
  const out = execFileSync("/bin/sh", ["-c", `printf '%s\\n' ${command}`], { encoding: "utf8" });
  return out.split("\n").slice(0, -1);
}

describe("resolveSkillHookCommand", () => {
  it("inserts a path as exactly one word, whatever it contains, in every quoting context", () => {
    expect(shellWords(resolved("${CLAUDE_SKILL_DIR}/check.sh"))).toEqual([`${NASTY}/check.sh`]);
    expect(shellWords(resolved("$CLAUDE_SKILL_DIR/check.sh --x"))).toEqual([
      `${NASTY}/check.sh`,
      "--x"
    ]);
    expect(shellWords(resolved('"${CLAUDE_SKILL_DIR}/check.sh"'))).toEqual([`${NASTY}/check.sh`]);
    expect(shellWords(resolved('"pre $CLAUDE_PROJECT_DIR post"'))).toEqual(["pre /proj dir post"]);
    expect(shellWords(resolved("'${CLAUDE_PLUGIN_DATA}'/x"))).toEqual(["/data dir/x"]);
    expect(shellWords(resolved("$CLAUDE_PLUGIN_ROOT"))).toEqual(["/root dir"]);
  });

  it("leaves escaped, longer and unknown names alone", () => {
    expect(resolved("echo \\$CLAUDE_SKILL_DIR")).toBe("echo \\$CLAUDE_SKILL_DIR");
    expect(resolved("echo $CLAUDE_SKILL_DIRX ${HOME}")).toBe("echo $CLAUDE_SKILL_DIRX ${HOME}");
  });

  it("refuses a single-quoted placeholder whose path contains a quote", () => {
    const result = resolveSkillHookCommand("cat '$CLAUDE_PROJECT_DIR/x'", {
      ...VALUES,
      CLAUDE_PROJECT_DIR: "/it's"
    });
    expect(result).toMatchObject({ ok: false });
    expect(!result.ok && result.reason).toContain("inside '…'");
  });

  it("refuses placeholders after constructs whose quoting it does not model", () => {
    for (const command of [
      "echo $(cat ${CLAUDE_SKILL_DIR}/x)",
      "echo `ls $CLAUDE_SKILL_DIR`",
      '"$(echo x)" ${CLAUDE_SKILL_DIR}/x',
      "echo ${FOO:-${CLAUDE_SKILL_DIR}}",
      "echo $'a' $CLAUDE_SKILL_DIR",
      "cat <<EOF $CLAUDE_SKILL_DIR"
    ]) {
      const result = resolveSkillHookCommand(command, VALUES);
      expect(result.ok, command).toBe(false);
    }
    // Before the first such construct the context is exact.
    expect(shellWords(resolved("${CLAUDE_SKILL_DIR}/a $(echo b)"))).toEqual([`${NASTY}/a`, "b"]);
  });

  it("refuses a path with a control character", () => {
    const result = resolveSkillHookCommand("$CLAUDE_SKILL_DIR/x", {
      ...VALUES,
      CLAUDE_SKILL_DIR: "/a\nb"
    });
    expect(result.ok).toBe(false);
  });

  it("rewrites harness install paths onto the package through the same insertion", () => {
    const result = resolveSkillHookCommand(".claude/skills/guard/scripts/check.sh", VALUES, {
      skillId: "guard",
      projectDir: "/proj dir"
    });
    expect(result.ok && shellWords(result.command)).toEqual([`${NASTY}/scripts/check.sh`]);
  });
});
