/**
 * Tests for skill injector.
 */

import { describe, it } from "vitest";
import assert from "node:assert";
import fs from "node:fs";
import path from "node:path";
import { injectSkills } from "./injector.js";
import { countTokens } from "../utils/tokenizer.js";
import type { Skill } from "./types.js";
import { makeTempDirSync } from "@mokun/core/test-support";

function makeSkill(overrides: Partial<Skill> = {}): Skill {
  return {
    id: overrides.id ?? "test-skill",
    name: overrides.name ?? "Test Skill",
    description: overrides.description ?? "",
    content: overrides.content ?? "Skill content.",
    slashCommand: overrides.slashCommand,
    mode: overrides.mode,
    references: overrides.references,
    ownsOutput: overrides.ownsOutput,
    injectAssets: overrides.injectAssets,
    injectAllowlist: overrides.injectAllowlist,
    sourceDir: overrides.sourceDir ?? "/test",
    source: overrides.source ?? "project",
    priority: overrides.priority ?? "normal",
    filePath: overrides.filePath ?? "/test/SKILL.md",
    contentByteOffset: overrides.contentByteOffset,
    executionContext: overrides.executionContext,
    agent: overrides.agent,
    hooks: overrides.hooks,
    assetFiles: overrides.assetFiles ?? []
  };
}

describe("injectSkills", () => {
  it("returns empty when no skills", () => {
    const base = "You are an agent.";
    const result = injectSkills(
      [],
      {
        enabled: true,
        tokenBudget: 2048,
        maxSkillsPerTurn: 5,
        discoveryDirs: []
      },
      base
    );
    assert.strictEqual(result.systemPrompt, base);
    assert.strictEqual(result.result.injected.length, 0);
  });

  it("injects a single skill", () => {
    const base = "You are an agent.";
    const skills = [makeSkill({ name: "design", content: "Design rules." })];
    const result = injectSkills(
      skills,
      {
        enabled: true,
        tokenBudget: 2048,
        maxSkillsPerTurn: 5,
        discoveryDirs: []
      },
      base
    );

    assert.ok(result.systemPrompt.includes("## SKILL: design"));
    assert.ok(result.systemPrompt.includes("Design rules."));
    assert.ok(result.systemPrompt.includes("by their absolute path under the package root"));
    assert.ok(!result.systemPrompt.includes("$MOKUN_SKILL_ROOT"));
    assert.ok(result.systemPrompt.includes("keep the workspace as cwd"));
    assert.ok(result.systemPrompt.includes("`read_skill_file` with `path` and `to`"));
    assert.ok(!result.systemPrompt.includes("cd` to the package root"));
    assert.strictEqual(result.result.injected.length, 1);
  });

  it("clamps an over-budget body instead of dropping the skill", () => {
    const base = "You are an agent.";
    const bigContent = Array.from({ length: 900 }, (_, i) => `unique-token-${i}`).join(" ");
    const skills = [makeSkill({ name: "big", content: bigContent, contentByteOffset: 40 })];
    const settings = {
      enabled: true,
      tokenBudget: 500,
      maxSkillsPerTurn: 5,
      discoveryDirs: []
    };

    const result = injectSkills(skills, settings, base);

    // The skill counts as injected — the model must see that it is loaded.
    assert.strictEqual(result.result.injected.length, 1);
    assert.strictEqual(result.result.skipped.length, 0);
    assert.ok(result.systemPrompt.includes("## SKILL: big"));
    assert.ok(result.systemPrompt.includes("unique-token-0"));

    // ...but only the head of the body, with a continuation pointer.
    assert.ok(!result.systemPrompt.includes("unique-token-899"));
    assert.ok(result.systemPrompt.includes("[SKILL.md TRUNCATED"));
    assert.ok(result.systemPrompt.includes("read_skill_file"));

    // The offset is an offset into SKILL.md, so it clears the frontmatter.
    const offset = Number(result.systemPrompt.match(/offset_bytes=(\d+)/)?.[1]);
    assert.ok(offset > 40, `expected offset past the frontmatter, got ${offset}`);
  });

  it("still skips when not even the scaffold fits", () => {
    const base = "You are an agent.";
    const skills = [makeSkill({ name: "big", content: "body" })];
    const settings = {
      enabled: true,
      tokenBudget: 5,
      maxSkillsPerTurn: 5,
      discoveryDirs: []
    };

    const result = injectSkills(skills, settings, base);
    assert.strictEqual(result.result.injected.length, 0);
    assert.strictEqual(result.result.skipped.length, 1);
  });

  it("respects max skills per turn", () => {
    const base = "You are an agent.";
    const skills = [
      makeSkill({ id: "a", name: "A" }),
      makeSkill({ id: "b", name: "B" }),
      makeSkill({ id: "c", name: "C" })
    ];
    const settings = {
      enabled: true,
      tokenBudget: 10000,
      maxSkillsPerTurn: 2,
      discoveryDirs: []
    };

    const result = injectSkills(skills, settings, base);
    assert.strictEqual(result.result.injected.length, 2);
    assert.strictEqual(result.result.skipped.length, 1);
  });

  it("prioritizes critical over normal", () => {
    const base = "You are an agent.";
    const skills = [
      makeSkill({ id: "low-pri", name: "Low", priority: "low" }),
      makeSkill({ id: "crit-pri", name: "Critical", priority: "critical" })
    ];
    const settings = {
      enabled: true,
      tokenBudget: 1000,
      maxSkillsPerTurn: 1,
      discoveryDirs: []
    };

    const result = injectSkills(skills, settings, base);
    assert.strictEqual(result.result.injected[0]!.id, "crit-pri");
  });

  it("skips when disabled", () => {
    const base = "You are an agent.";
    const skills = [makeSkill()];
    const settings = {
      enabled: false,
      tokenBudget: 2048,
      maxSkillsPerTurn: 5,
      discoveryDirs: []
    };

    const result = injectSkills(skills, settings, base);
    assert.strictEqual(result.systemPrompt, base);
  });

  it("leans owns_output skills: no junk asset bodies, no manifest catalog card", () => {
    const dir = makeTempDirSync("mokun-lean-skill-");
    try {
      const junkHtml = `<html>${"x".repeat(8_000)}</html>`;
      const skills = [
        makeSkill({
          id: "example-deck-builder",
          name: "Example Deck Builder",
          description: "Build pixel-perfect slide decks as self-contained HTML",
          ownsOutput: true,
          content: "Lean index. Use reference/component-index.md.",
          sourceDir: dir,
          filePath: path.join(dir, "SKILL.md"),
          assetFiles: [
            { relativePath: "AGENTS.md", content: "# maintenance " + "y".repeat(2_000) },
            { relativePath: "examples/blocks-gallery.html", content: junkHtml },
            {
              relativePath: "scripts/build_deck.py",
              content: "print('build')\n" + "z".repeat(2_000)
            },
            { relativePath: "reference/blocks.md", content: "# blocks catalog" },
            { relativePath: "assets/logo.png", content: null }
          ]
        })
      ];

      const result = injectSkills(
        skills,
        {
          enabled: true,
          tokenBudget: 32000,
          maxSkillsPerTurn: 5,
          discoveryDirs: []
        },
        "BASE"
      );

      const text = result.result.promptText;
      assert.ok(text.includes("read_skill_file"));
      assert.ok(text.includes("examples/"));
      assert.ok(!text.includes(junkHtml));
      assert.ok(!text.includes("# maintenance "));
      assert.ok(!text.includes("print('build')"));
      // Lean: well under the old ~34k greedy injection footprint
      assert.ok(countTokens(text) < 12_000, `expected lean injection, got ${countTokens(text)}`);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("lists assets on demand by default and embeds only on explicit inject_assets", () => {
    const settings = {
      enabled: true,
      tokenBudget: 10000,
      maxSkillsPerTurn: 5,
      discoveryDirs: []
    };
    const style = (injectAssets?: Skill["injectAssets"]) =>
      makeSkill({
        id: "style",
        name: "Style Guide",
        description: "Coding conventions",
        content: "Follow these rules.",
        injectAssets,
        assetFiles: [{ relativePath: "rules.md", content: "NO_ANY_TYPES_ALLOWED_MARKER" }]
      });
    const lazy = injectSkills([style()], settings, "BASE").result.promptText;
    assert.ok(!lazy.includes("NO_ANY_TYPES_ALLOWED_MARKER"));
    assert.ok(lazy.includes("read on demand with `read_skill_file`"));
    assert.ok(lazy.includes("rules.md"));

    const greedy = injectSkills([style("greedy")], settings, "BASE").result.promptText;
    assert.ok(greedy.includes("NO_ANY_TYPES_ALLOWED_MARKER"));
  });

  it("rewrites Copilot MCP names and adds dialect cards when needed", () => {
    const settings = {
      enabled: true,
      tokenBudget: 10_000,
      maxSkillsPerTurn: 5,
      discoveryDirs: []
    };
    const mcp = injectSkills(
      [
        makeSkill({
          id: "penpot",
          name: "Penpot",
          content: "Call mcp__penpot__execute_code on the selection."
        })
      ],
      settings,
      "BASE"
    );
    assert.ok(mcp.result.promptText.includes("mcp_penpot_execute_code"));
    assert.ok(!mcp.result.promptText.includes("mcp__penpot__execute_code"));
    assert.ok(mcp.result.promptText.includes("`mcp__server__tool`→`mcp_server_tool`"));

    const officeSkill = makeSkill({
      id: "xlsx",
      name: "xlsx",
      content: "Use openpyxl. Do not pip install."
    });
    const office = injectSkills([officeSkill], settings, "BASE", "chat");
    assert.ok(office.result.promptText.includes("create_document"));
    assert.ok(office.result.promptText.includes("run_analysis"));
    // Code mode offers no Office renderers — the card must not name them.
    const codeOffice = injectSkills([officeSkill], settings, "BASE", "code");
    assert.ok(!codeOffice.result.promptText.includes("create_document"));
    assert.ok(codeOffice.result.promptText.includes("run_analysis"));

    const smithery = injectSkills(
      [
        makeSkill({
          id: "smithery-cli",
          name: "Smithery CLI",
          content: "Run `npx @smithery/cli` then smithery mcp add github."
        })
      ],
      settings,
      "BASE"
    );
    assert.ok(smithery.result.promptText.includes("Smithery CLI is a parallel MCP installer"));
    assert.ok(!smithery.result.promptText.includes("`Write`→`workspace_create`"));
  });

  it("renders fork directives, hook notices and dynamic context per surface", () => {
    const settings = {
      enabled: true,
      tokenBudget: 8000,
      maxSkillsPerTurn: 5,
      discoveryDirs: []
    };
    const skills = [
      makeSkill({
        name: "fork-skill",
        content: "Changed: !`git diff --name-only`",
        executionContext: "fork",
        agent: "Explore",
        source: "global",
        hooks: { PreToolUse: [{ matcher: "Bash", hooks: [{ command: "echo hi" }] }] }
      })
    ];
    const code = injectSkills(skills, settings, "", "code", { workspaceRoot: "/ws" }).result
      .promptText;
    assert.ok(code.includes("Execution context: fork"));
    assert.ok(code.includes('agent_type: "explore"'));
    assert.ok(code.includes("does not run them"));
    assert.ok(code.includes("Changed: [output of command #1]"));
    assert.ok(code.includes("1. `git diff --name-only`"));
    const chat = injectSkills(skills, settings, "", "chat").result.promptText;
    assert.ok(!chat.includes("spawn_subagent"));
    assert.ok(chat.includes("Sub-agents are not available here"));
  });
});
