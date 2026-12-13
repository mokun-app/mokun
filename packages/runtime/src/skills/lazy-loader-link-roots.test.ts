import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";

const resolveCalls = vi.hoisted(() => ({ count: 0 }));

vi.mock("./claude-plugin-skills.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./claude-plugin-skills.js")>();
  return {
    ...actual,
    resolveEnabledClaudePlugins: (
      ...args: Parameters<typeof actual.resolveEnabledClaudePlugins>
    ) => {
      resolveCalls.count += 1;
      return actual.resolveEnabledClaudePlugins(...args);
    }
  };
});

const { clearSkillCache, discoverSkillsMetadata } = await import("./lazy-loader.js");

describe("discoverSkillsMetadata link roots", () => {
  const originalHome = process.env.HOME;
  afterEach(() => {
    process.env.HOME = originalHome;
    clearSkillCache();
  });

  it("builds the install-root list once for many linked project skills", () => {
    const home = makeTempDirSync("mokun-linkroots-home-");
    const project = makeTempDirSync("mokun-linkroots-proj-");
    process.env.HOME = home;
    clearSkillCache();
    mkdirSync(path.join(project, ".claude", "skills"), { recursive: true });
    const names = ["a", "b", "c", "d", "e"];
    for (const name of names) {
      const target = path.join(home, ".agents", "skills", name);
      mkdirSync(target, { recursive: true });
      writeFileSync(path.join(target, "SKILL.md"), `---\nname: ${name}\ndescription: d\n---\nx\n`);
      symlinkSync(target, path.join(project, ".claude", "skills", name));
    }
    resolveCalls.count = 0;
    const found = discoverSkillsMetadata(project, [".claude/skills"]);
    expect(found.filter((meta) => meta.source === "project")).toHaveLength(names.length);
    // One call for the shared link roots, one for the plugin skill walk.
    expect(resolveCalls.count).toBeLessThanOrEqual(2);
  });
});
