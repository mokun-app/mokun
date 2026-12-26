import { mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  readActiveSkillFile,
  resolveActiveSkillPath,
  resolveActiveSkillForPath,
  rewriteHarnessSkillInstallPaths,
  substituteSkillPathPlaceholders
} from "./skill-path-resolve.js";
import { skillGrantRoots } from "../utils/skill-grant-roots.js";
import type { SkillPathLookup } from "../utils/skill-grant-roots.js";
import { getSkillStateDir } from "../utils/skill-paths.js";
import { makeTempDirSync } from "@mokun/core/test-support";

describe("resolveActiveSkillPath", () => {
  const hook = {
    id: "hook-development",
    name: "Hook Development",
    legacyIds: ["hook development"],
    sourceDir: "/s/hook"
  };
  const alpha = { id: "alpha:review", name: "review", sourceDir: "/p/alpha/review" };
  const beta = { id: "beta:review", name: "review", sourceDir: "/p/beta/review" };

  it("accepts every spelling load_skill accepts", () => {
    for (const key of [
      "hook-development",
      "Hook Development",
      "hook development",
      "HOOK_DEVELOPMENT"
    ]) {
      expect(resolveActiveSkillPath(key, [hook, alpha])).toBe(hook);
    }
    expect(resolveActiveSkillPath("review", [hook, alpha])).toBe(alpha);
    expect(resolveActiveSkillPath("alpha:review", [alpha, beta])).toBe(alpha);
  });

  it("lists candidate ids for an ambiguous bare plugin name", () => {
    expect(() => resolveActiveSkillPath("review", [alpha, beta])).toThrow(
      /ambiguous.*read_skill_file.*alpha:review, beta:review/
    );
  });

  it("names the active skills when the key matches none", () => {
    expect(() => resolveActiveSkillPath("deck", [hook])).toThrow(
      "Skill not found or not active: deck. Active skills: hook-development."
    );
  });
});

describe("readActiveSkillFile", () => {
  it("reads text from the active skill package", () => {
    const root = makeTempDirSync("mokun-skill-read-");
    const skillDir = path.join(root, "brand");
    mkdirSync(skillDir, { recursive: true });
    writeFileSync(path.join(skillDir, "SKILL.md"), "# Skill");

    const content = readActiveSkillFile("brand", "SKILL.md", [
      { id: "brand", sourceDir: skillDir }
    ]);
    expect(content).toContain("# Skill");
  });

  it("rewrites harness install paths in linked skill files", () => {
    const root = makeTempDirSync("mokun-skill-harness-");
    const skillDir = path.join(root, "impeccable");
    mkdirSync(path.join(skillDir, "reference"), { recursive: true });
    writeFileSync(
      path.join(skillDir, "reference", "teach.md"),
      "Run `node .agents/skills/impeccable/scripts/load-context.mjs`\n"
    );

    const content = readActiveSkillFile("impeccable", "reference/teach.md", [
      { id: "impeccable", sourceDir: skillDir }
    ]);
    expect(content).toContain(`node ${skillDir}/scripts/load-context.mjs`);
    expect(content).not.toContain(".agents/skills/impeccable");
  });

  it("rewrites Copilot MCP spellings in linked skill files", () => {
    const root = makeTempDirSync("mokun-skill-mcp-");
    const skillDir = path.join(root, "penpot");
    mkdirSync(path.join(skillDir, "reference"), { recursive: true });
    writeFileSync(
      path.join(skillDir, "reference", "mcp.md"),
      "Call mcp__penpot__execute_code with the selection.\n"
    );

    const content = readActiveSkillFile("penpot", "reference/mcp.md", [
      { id: "penpot", sourceDir: skillDir }
    ]);
    expect(content).toContain("mcp_penpot_execute_code");
    expect(content).not.toContain("mcp__penpot__");
  });
});

describe("readActiveSkillFile placeholders and path shapes", () => {
  function pkg(): { root: string; skillDir: string } {
    const root = makeTempDirSync("mokun-skill-ph-");
    const skillDir = path.join(root, "brand");
    mkdirSync(path.join(skillDir, "references"), { recursive: true });
    return { root, skillDir };
  }

  it("substitutes ${CLAUDE_PROJECT_DIR} with the project dir the caller passes", () => {
    const { skillDir } = pkg();
    writeFileSync(path.join(skillDir, "references", "env.md"), "cd ${CLAUDE_PROJECT_DIR}/app\n");
    const content = readActiveSkillFile(
      "brand",
      "references/env.md",
      [{ id: "brand", sourceDir: skillDir }],
      { projectDir: "/work/demo" }
    );
    expect(content).toContain("cd /work/demo/app");
    expect(content).not.toContain("CLAUDE_PROJECT_DIR");
  });

  it("reads a name that merely contains two dots, and refuses a `..` segment", () => {
    const { root, skillDir } = pkg();
    writeFileSync(path.join(skillDir, "references", "foo..bar.md"), "dotted");
    writeFileSync(path.join(root, "secret.md"), "outside");
    const skills = [{ id: "brand", sourceDir: skillDir }];
    expect(readActiveSkillFile("brand", "references/foo..bar.md", skills)).toContain("dotted");
    expect(() => readActiveSkillFile("brand", "../secret.md", skills)).toThrow(
      "Invalid skill-relative path"
    );
    expect(() => readActiveSkillFile("brand", "references/../../secret.md", skills)).toThrow(
      "Invalid skill-relative path"
    );
    expect(() => readActiveSkillFile("brand", "references\\..\\x.md", skills)).toThrow(
      "Invalid skill-relative path"
    );
  });

  it("applies the reference soft cap and continuation hint on its own", () => {
    const { skillDir } = pkg();
    writeFileSync(path.join(skillDir, "references", "big.md"), "x".repeat(100 * 1024));
    const content = readActiveSkillFile("brand", "references/big.md", [
      { id: "brand", sourceDir: skillDir }
    ]);
    expect(content).toContain("offset_bytes=");
    expect(content).toContain("copy it with read_skill_file path + `to`");
  });
});

describe("plugin-level files", () => {
  function plugin(): { pluginRoot: string; skill: SkillPathLookup; sibling: string } {
    const pluginRoot = makeTempDirSync("mokun-plugin-root-");
    const skillDir = path.join(pluginRoot, "skills", "review");
    mkdirSync(skillDir, { recursive: true });
    mkdirSync(path.join(pluginRoot, "templates"), { recursive: true });
    writeFileSync(path.join(skillDir, "SKILL.md"), "# review");
    writeFileSync(path.join(pluginRoot, "templates", "pr.md"), "plugin template");
    const sibling = path.join(makeTempDirSync("mokun-plugin-other-"), "secret.md");
    writeFileSync(sibling, "not yours");
    return { pluginRoot, skill: { id: "kit:review", sourceDir: skillDir, pluginRoot }, sibling };
  }

  it("reads a file under the plugin root by its absolute path", () => {
    const { pluginRoot, skill } = plugin();
    const abs = path.join(pluginRoot, "templates", "pr.md");
    expect(readActiveSkillFile("kit:review", abs, [skill])).toContain("plugin template");
    expect(resolveActiveSkillForPath(abs, [skill])).toBe(skill);
  });

  it("never reads beyond the plugin root, nor through a link that leaves it", () => {
    const { pluginRoot, skill, sibling } = plugin();
    expect(() => readActiveSkillFile("kit:review", sibling, [skill])).toThrow(/escapes/);
    symlinkSync(sibling, path.join(pluginRoot, "templates", "leak.md"));
    expect(() =>
      readActiveSkillFile("kit:review", path.join(pluginRoot, "templates", "leak.md"), [skill])
    ).toThrow(/escapes/);
  });

  it("a standalone skill has no plugin root to read from", () => {
    const { pluginRoot, skill } = plugin();
    const standalone = { id: "kit:review", sourceDir: skill.sourceDir };
    expect(() =>
      readActiveSkillFile("kit:review", path.join(pluginRoot, "templates", "pr.md"), [standalone])
    ).toThrow(/escapes/);
  });
});

describe("skillGrantRoots", () => {
  it("lists package and plugin roots once, and nothing that holds the home folder", () => {
    const home = process.env.HOME ?? "";
    const roots = skillGrantRoots([
      { id: "a", sourceDir: "/opt/plugins/kit/skills/a", pluginRoot: "/opt/plugins/kit" },
      { id: "b", sourceDir: "/opt/plugins/kit/skills/b", pluginRoot: "/opt/plugins/kit" },
      { id: "c", sourceDir: home },
      { id: "d", sourceDir: path.dirname(home) }
    ]);
    expect(roots).toEqual([
      "/opt/plugins/kit/skills/a",
      "/opt/plugins/kit",
      "/opt/plugins/kit/skills/b"
    ]);
  });
});

describe("rewriteHarnessSkillInstallPaths", () => {
  const skill = {
    id: "impeccable",
    sourceDir: "/Users/me/.config/mokun/skills/impeccable"
  };

  it("rewrites relative, dotted, and workspace-absolute spellings", () => {
    const ws = "/Users/me/project";
    expect(
      rewriteHarnessSkillInstallPaths("node .agents/skills/impeccable/scripts/x.mjs", [skill])
    ).toBe("node /Users/me/.config/mokun/skills/impeccable/scripts/x.mjs");
    expect(
      rewriteHarnessSkillInstallPaths("node ./.claude/skills/impeccable/scripts/x.mjs", [skill])
    ).toBe("node /Users/me/.config/mokun/skills/impeccable/scripts/x.mjs");
    expect(
      rewriteHarnessSkillInstallPaths(
        `node ${ws}/.cursor/skills/impeccable/scripts/x.mjs`,
        [skill],
        { workspaceRoot: ws }
      )
    ).toBe("node /Users/me/.config/mokun/skills/impeccable/scripts/x.mjs");
  });

  it("can rewrite onto $MOKUN_SKILL_ROOT", () => {
    expect(
      rewriteHarnessSkillInstallPaths("node .agents/skills/impeccable/scripts/x.mjs", [skill], {
        destForSkill: () => "$MOKUN_SKILL_ROOT"
      })
    ).toBe("node $MOKUN_SKILL_ROOT/scripts/x.mjs");
  });
});

describe("substituteSkillPathPlaceholders", () => {
  it("expands Claude placeholders and harness install paths", () => {
    const text = [
      "Read ${CLAUDE_SKILL_DIR}/scripts/a.py",
      "node .agents/skills/deck/scripts/b.py"
    ].join("\n");
    const out = substituteSkillPathPlaceholders(text, {
      skillDir: "/skills/deck",
      projectDir: "/ws",
      skillId: "deck"
    });
    expect(out).toContain("Read /skills/deck/scripts/a.py");
    expect(out).toContain("node /skills/deck/scripts/b.py");
    expect(out).not.toContain(".agents/skills/deck");
  });

  it("maps CLAUDE_PLUGIN_ROOT to the plugin root for plugin skills, else the skill dir", () => {
    const text = "bash ${CLAUDE_PLUGIN_ROOT}/scripts/x.sh; ls $CLAUDE_PLUGIN_DATA";
    const plugin = substituteSkillPathPlaceholders(text, {
      skillDir: "/p/tools/1.0/skills/lint",
      projectDir: "/ws",
      skillId: "tools:lint",
      pluginRoot: "/p/tools/1.0"
    });
    expect(plugin).toContain("bash /p/tools/1.0/scripts/x.sh");
    expect(plugin).toContain(`ls ${getSkillStateDir("tools:lint")}`);
    const standalone = substituteSkillPathPlaceholders(text, {
      skillDir: "/skills/deck",
      projectDir: "/ws"
    });
    expect(standalone).toContain("bash /skills/deck/scripts/x.sh");
  });

  it("does not rewrite an install path again inside an already absolute path", () => {
    const out = substituteSkillPathPlaceholders(
      "run ${CLAUDE_SKILL_DIR}/check.sh; also ~/.claude/skills/guard/x.sh",
      { skillDir: "/ws/.claude/skills/guard", projectDir: "/ws", skillId: "guard" }
    );
    expect(out).toBe("run /ws/.claude/skills/guard/check.sh; also ~/.claude/skills/guard/x.sh");
  });
});
