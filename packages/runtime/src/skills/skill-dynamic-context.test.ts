import { describe, expect, it } from "vitest";

import { extractSkillDynamicContext, rewriteSkillDynamicContext } from "./skill-dynamic-context.js";

describe("extractSkillDynamicContext", () => {
  it("turns inline !`cmd` into numbered markers", () => {
    const { text, commands } = extractSkillDynamicContext(
      "Files changed: !`git diff --name-only`\n- Status (!`git status -s`)\nHi!`not a command`"
    );
    expect(commands).toEqual(["git diff --name-only", "git status -s"]);
    expect(text).toBe(
      "Files changed: [output of command #1]\n- Status ([output of command #2])\nHi!`not a command`"
    );
  });

  it("collects ```! fenced multi-line commands", () => {
    const { text, commands } = extractSkillDynamicContext(
      "Before\n```!\nnode --version\nnpm --version\n```\nAfter"
    );
    expect(commands).toEqual(["node --version\nnpm --version"]);
    expect(text).toBe("Before\n[output of command #1]\nAfter");
  });

  it("leaves commands inside ordinary code fences alone (documentation)", () => {
    const body = "```markdown\nFiles: !`git diff`\n```\n~~~\n!`ls`\n~~~";
    expect(extractSkillDynamicContext(body)).toEqual({ text: body, commands: [] });
  });
});

describe("rewriteSkillDynamicContext", () => {
  it("prepends an approval-gated run instruction naming the shell tool", () => {
    const out = rewriteSkillDynamicContext("Tests: !`npm test`");
    expect(out).toContain("Mokun does not run them automatically");
    expect(out).toContain("`shell_exec`");
    expect(out).toContain("1. `npm test`");
    expect(out.endsWith("Tests: [output of command #1]")).toBe(true);
  });

  it("is a no-op without dynamic context", () => {
    expect(rewriteSkillDynamicContext("Nothing to run!")).toBe("Nothing to run!");
  });
});
