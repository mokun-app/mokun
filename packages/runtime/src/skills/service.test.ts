import { writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { SkillService } from "./service.js";
import type { Skill } from "./types.js";
import { makeTempDir } from "@mokun/core/test-support";

function makeSkill(overrides: Partial<Skill> = {}): Skill {
  return {
    id: overrides.id ?? "react-ui",
    name: overrides.name ?? "React UI",
    description: overrides.description ?? "Use for React component and frontend UI work.",
    content: overrides.content ?? "Always use accessible controls and responsive layout.",
    slashCommand: overrides.slashCommand,
    mode: overrides.mode,
    references: overrides.references,
    dependencies: overrides.dependencies,
    compatibility: overrides.compatibility,
    modelInvocable: overrides.modelInvocable,
    argumentHint: overrides.argumentHint,
    userInvocable: overrides.userInvocable,
    disallowedTools: overrides.disallowedTools,
    ownsOutput: overrides.ownsOutput,
    sourceDir: overrides.sourceDir ?? "/skills/react-ui",
    source: overrides.source ?? "project",
    priority: overrides.priority ?? "normal",
    filePath: overrides.filePath ?? "/skills/react-ui/SKILL.md",
    assetFiles: overrides.assetFiles ?? []
  };
}

async function makeDiskSkill(overrides: Partial<Skill> = {}): Promise<Skill> {
  const root = await makeTempDir("mokun-skill-service-");
  const filePath = path.join(root, "SKILL.md");
  const base = makeSkill({ ...overrides, sourceDir: root, filePath });
  await writeFile(
    filePath,
    ["---", `name: ${base.name}`, `description: ${base.description}`, "---", base.content].join(
      "\n"
    )
  );
  return base;
}

describe("SkillService per-project disable list", () => {
  it("keeps a switched-off skill listed but never offers, resolves or loads it", () => {
    const service = new SkillService({
      enabled: true,
      tokenBudget: 10_000,
      maxSkillsPerTurn: 5,
      discoveryDirs: []
    }).addSkills([
      makeSkill(),
      makeSkill({ id: "docs-writer", name: "Docs Writer", slashCommand: "/docs-writer" })
    ]);

    service.setDisabledSkills(["react-ui"]);

    expect(service.listMeta().map((skill) => skill.id)).toEqual(["react-ui", "docs-writer"]);
    expect(service.listCatalogEntries().map((entry) => entry.id)).toEqual(["docs-writer"]);
    expect(service.loadSkill("react-ui").success).toBe(false);
    expect(service.loadSkill("docs-writer").success).toBe(true);
    expect(service.openSkill("react-ui")).toBeNull();

    service.setDisabledSkills([]);
    expect(service.listCatalogEntries().map((entry) => entry.id)).toContain("react-ui");
  });
});

describe("SkillService progressive disclosure", () => {
  it("lists enabled skill metadata via listCatalogEntries without injecting bodies by default", () => {
    const service = new SkillService({
      enabled: true,
      tokenBudget: 10_000,
      maxSkillsPerTurn: 5,
      discoveryDirs: []
    }).addSkills([makeSkill()]);

    expect(service.renderActiveBodies()).toEqual([]);
    expect(service.listCatalogEntries()).toEqual([
      {
        id: "react-ui",
        name: "React UI",
        description: "Use for React component and frontend UI work."
      }
    ]);
  });

  it("injects the full body; catalog stays on listCatalogEntries (Context Epoch)", async () => {
    const service = new SkillService({
      enabled: true,
      tokenBudget: 10_000,
      maxSkillsPerTurn: 5,
      discoveryDirs: []
    }).addSkills([
      await makeDiskSkill(),
      makeSkill({
        id: "pdf",
        name: "PDF Tools",
        description: "Use for reading and extracting PDF files.",
        content: "Extract text with the pdf helper.",
        sourceDir: "/skills/pdf",
        filePath: "/skills/pdf/SKILL.md"
      })
    ]);

    service.loadSkill("react-ui");
    const bodies = service.renderActiveBodies();

    expect(bodies.map((body) => body.id)).toEqual(["react-ui"]);
    expect(bodies[0]!.text.startsWith("[skill body: react-ui]\n")).toBe(true);
    expect(bodies[0]!.text).toContain("## SKILL: React UI");
    expect(bodies[0]!.text).toContain("Always use accessible controls");
    expect(bodies[0]!.text).not.toContain("AVAILABLE SKILLS");
    expect(
      service
        .listCatalogEntries()
        .map((e) => e.name)
        .sort()
    ).toEqual(["PDF Tools", "React UI"]);
  });

  it("lists every discovered skill as available, with no per-skill switch", () => {
    const service = new SkillService({
      enabled: true,
      tokenBudget: 10_000,
      maxSkillsPerTurn: 5,
      discoveryDirs: []
    }).addSkills([makeSkill()]);

    expect(service.listCatalogEntries().map((e) => e.id)).toEqual(["react-ui"]);
    expect(service.loadSkill("react-ui").success).toBe(true);
    service.prepareForPrompt();
    expect(service.getActiveSkillSnapshots().map((s) => s.id)).toEqual(["react-ui"]);
  });

  it("never auto-activates from prompt wording; sticky loads persist until clear", () => {
    const service = new SkillService({
      enabled: true,
      tokenBudget: 10_000,
      maxSkillsPerTurn: 5,
      discoveryDirs: []
    }).addSkills([makeSkill()]);

    service.prepareForPrompt();
    expect(service.hasSessionActiveSkills()).toBe(false);

    service.loadSkill("react-ui");
    service.prepareForPrompt();
    expect(service.getActiveSkillSnapshots().map((s) => s.id)).toEqual(["react-ui"]);

    service.clearSessionSkills();
    service.prepareForPrompt();
    expect(service.hasSessionActiveSkills()).toBe(false);
  });

  it("renders an unchanged skill to the same body and none once skills are off", async () => {
    const service = new SkillService({
      enabled: true,
      tokenBudget: 10_000,
      maxSkillsPerTurn: 5,
      discoveryDirs: []
    }).addSkills([await makeDiskSkill()]);

    service.loadSkill("react-ui");
    const first = service.renderActiveBodies();
    expect(service.loadSkill("react-ui").success).toBe(true);
    service.prepareForPrompt();
    service.prepareForPrompt({ maxPromptTokens: 65_536 });
    expect(service.renderActiveBodies()).toEqual(first);

    expect(first).toHaveLength(1);
    service.setEnabled(false);
    expect(service.renderActiveBodies()).toEqual([]);
  });

  it("renders every loaded skill on its own and keeps both in the catalog entries", async () => {
    const service = new SkillService({
      enabled: true,
      tokenBudget: 10_000,
      maxSkillsPerTurn: 1,
      discoveryDirs: []
    }).addSkills([
      await makeDiskSkill({ id: "react-ui", priority: "critical" }),
      await makeDiskSkill({
        id: "pdf",
        name: "PDF Tools",
        description: "Use for reading and extracting PDF files.",
        content: "Extract text with the pdf helper."
      })
    ]);

    service.loadSkill("react-ui");
    service.loadSkill("pdf");

    expect(
      service
        .renderActiveBodies()
        .map((b) => b.id)
        .sort()
    ).toEqual(["pdf", "react-ui"]);
    expect(service.renderBody("pdf")?.text).toContain("Extract text with the pdf helper.");
    const names = service
      .listCatalogEntries()
      .map((e) => e.name)
      .sort();
    expect(names).toEqual(["PDF Tools", "React UI"]);
  });

  it("resolves a skill id the model derived from prose (last-30-days → last30days)", () => {
    const service = new SkillService({
      enabled: true,
      tokenBudget: 10_000,
      maxSkillsPerTurn: 5,
      discoveryDirs: []
    }).addSkills([makeSkill({ id: "last30days", name: "last30days" })]);

    expect(service.loadSkill("last-30-days").skillId).toBe("last30days");
    expect(service.loadSkill("last 30 days").skillId).toBe("last30days");
    expect(service.loadSkill("something-else").success).toBe(false);
  });

  it("surfaces a skill's declared MCP servers for the pin path", () => {
    const service = new SkillService({
      enabled: true,
      tokenBudget: 10_000,
      maxSkillsPerTurn: 5,
      discoveryDirs: []
    }).addSkills([
      makeSkill({
        id: "penpot",
        dependencies: {
          tools: [
            { type: "mcp", value: "mcp__penpot" },
            { type: "tool", value: "mcp__plugin_asana_asana__asana_create_task" }
          ],
          mcpServers: ["linear", "Playwright"]
        }
      })
    ]);

    expect(service.getActiveSkillDeclaredMcpServers()).toEqual([]);
    service.loadSkill("penpot");
    expect(service.getActiveSkillDeclaredMcpServers().sort()).toEqual([
      "Playwright",
      "asana-asana",
      "linear",
      "mcp__penpot"
    ]);
  });

  it("keeps disable-model-invocation skills out of the model's reach; the user can still run them", () => {
    // Claude Code semantics: not in the catalog, not loadable by the model —
    // only the user's slash command starts it. Once active, a model re-load acks.
    const service = new SkillService({
      enabled: true,
      tokenBudget: 10_000,
      maxSkillsPerTurn: 5,
      discoveryDirs: []
    }).addSkills([
      makeSkill({
        id: "deploy",
        name: "deploy",
        description: "Deploy the application to production.",
        modelInvocable: false
      }),
      makeSkill({
        id: "other",
        name: "other",
        sourceDir: "/skills/o",
        filePath: "/skills/o/SKILL.md"
      })
    ]);

    expect(service.listCatalogEntries().map((e) => e.name)).toEqual(["other"]);
    const refused = service.loadSkill("deploy");
    expect(refused.success).toBe(false);
    expect(refused.message).toContain("/deploy");
    expect(service.getActiveSkillSnapshots()).toEqual([]);

    service.activateForCommand("deploy"); // composer path for a `/deploy` hint
    expect(service.loadSkill("deploy").success).toBe(true);
    expect(service.getActiveSkillSnapshots().map((s) => s.id)).toEqual(["deploy"]);
  });

  it("keeps structural skills active across submits, /clear and every session view", () => {
    const service = new SkillService({
      enabled: true,
      tokenBudget: 10_000,
      maxSkillsPerTurn: 5,
      discoveryDirs: []
    }).addSkills([
      makeSkill({
        id: "design-deck",
        name: "design-deck",
        modelInvocable: false,
        source: "builtin"
      }),
      makeSkill({
        id: "other",
        name: "other",
        sourceDir: "/skills/o",
        filePath: "/skills/o/SKILL.md"
      })
    ]);
    const view = service.forSession();

    view.setStructuralSkills(["design-deck"]);
    view.prepareForPrompt();
    expect(view.getActiveSkillSnapshots().map((s) => s.id)).toEqual(["design-deck"]);
    // Another conversation of the runtime (another project) never gets it.
    const sibling = service.forSession();
    sibling.prepareForPrompt();
    expect(sibling.hasSessionActiveSkills()).toBe(false);
    // Never offered to the model's catalog, still rendered.
    expect(view.listCatalogEntries().map((e) => e.name)).toEqual(["other"]);

    view.clearSessionSkills();
    view.prepareForPrompt();
    expect(view.getActiveSkillSnapshots().map((s) => s.id)).toEqual(["design-deck"]);

    view.setStructuralSkills([]);
    view.prepareForPrompt();
    expect(view.hasSessionActiveSkills()).toBe(false);
  });

  it("lets the model load a user-invoked skill only while a structural fact admits it", () => {
    const service = new SkillService({
      enabled: true,
      tokenBudget: 10_000,
      maxSkillsPerTurn: 5,
      discoveryDirs: []
    }).addSkills([
      makeSkill({ id: "design-auto", name: "design-auto", modelInvocable: false }),
      makeSkill({
        id: "design-deck",
        name: "design-deck",
        modelInvocable: false,
        sourceDir: "/skills/d",
        filePath: "/skills/d/SKILL.md"
      })
    ]);
    const view = service.forSession();
    expect(view.loadSkill("design-deck").success).toBe(false);

    // An `auto` design project: its own skill is active, the type skills admissible.
    view.setStructuralSkills(["design-auto"], ["design-deck"]);
    view.prepareForPrompt();
    expect(view.loadSkill("design-deck").success).toBe(true);
    view.prepareForPrompt();
    expect(
      view
        .getActiveSkillSnapshots()
        .map((s) => s.id)
        .sort()
    ).toEqual(["design-auto", "design-deck"]);

    const fresh = service.forSession();
    fresh.setStructuralSkills(["design-auto"]);
    expect(fresh.loadSkill("design-deck").success).toBe(false);
  });

  it("scales the injected body budget with the live prompt window", async () => {
    const service = new SkillService({
      enabled: true,
      tokenBudget: 32_000,
      maxSkillsPerTurn: 5,
      discoveryDirs: []
    }).addSkills([await makeDiskSkill({ content: "word ".repeat(12_000) })]);

    service.loadSkill("react-ui");
    service.prepareForPrompt({ maxPromptTokens: 200_000 });
    const wide = service.renderBody("react-ui")!.text;
    service.prepareForPrompt({ maxPromptTokens: 16_000 });
    const narrow = service.renderBody("react-ui")!.text;
    expect(narrow.length).toBeLessThan(wide.length);
    expect(narrow).toContain("read_skill_file");
  });

  it("maps the remaining Agent Skills invocation fields", () => {
    const service = new SkillService({
      enabled: true,
      tokenBudget: 10_000,
      maxSkillsPerTurn: 5,
      discoveryDirs: []
    }).addSkills([
      makeSkill({ id: "loop", name: "loop", disallowedTools: ["AskUserQuestion", "WebSearch"] }),
      makeSkill({
        id: "background-knowledge",
        name: "background-knowledge",
        userInvocable: false,
        sourceDir: "/skills/bg",
        filePath: "/skills/bg/SKILL.md"
      })
    ]);

    // `user-invocable: false` hides from the `/` palette, nothing else.
    const hints = service.listCommandHints().map((h) => h.skillId);
    expect(hints).toContain("loop");
    expect(hints).not.toContain("background-knowledge");
    expect(service.loadSkill("background-knowledge").success).toBe(true);

    // `disallowed-tools` resolves to Mokun names for the plan to subtract.
    service.loadSkill("loop");
    expect(service.getActiveSkillDisallowedTools().sort()).toEqual([
      "request_user_input",
      "web_search"
    ]);
  });

  it("loads a skill explicitly via loadSkill", () => {
    const service = new SkillService({
      enabled: true,
      tokenBudget: 10_000,
      maxSkillsPerTurn: 5,
      discoveryDirs: []
    }).addSkills([makeSkill({ id: "deck", name: "Deck Builder" })]);

    const result = service.loadSkill("deck");
    expect(result.success).toBe(true);
    expect(service.getActiveSkillSnapshots()).toEqual([{ id: "deck", name: "Deck Builder" }]);
  });

  it("filters skills by chat surface mode", () => {
    const service = new SkillService({
      enabled: true,
      tokenBudget: 10_000,
      maxSkillsPerTurn: 5,
      discoveryDirs: []
    })
      .addSkills([
        makeSkill({ id: "chat-only", mode: "chat" }),
        makeSkill({ id: "code-only", mode: "code" })
      ])
      .setSurfaceMode("chat");

    expect(service.loadSkill("code-only").success).toBe(false);
    expect(service.loadSkill("chat-only").success).toBe(true);
  });

  it("flags skills that own their output for artifact tool suppression", () => {
    const service = new SkillService({
      enabled: true,
      tokenBudget: 10_000,
      maxSkillsPerTurn: 5,
      discoveryDirs: []
    }).addSkills([
      makeSkill({
        id: "example-deck-builder",
        name: "Example Deck Builder",
        description: "Build pixel-perfect slide decks as self-contained HTML",
        ownsOutput: true
      })
    ]);

    service.loadSkill("example-deck-builder");
    expect(service.getActiveSkillOutputPolicy().suppressArtifactTools).toBe(true);
  });
});

describe("SkillService session views", () => {
  const settings = () => ({
    enabled: true,
    tokenBudget: 10_000,
    maxSkillsPerTurn: 5,
    discoveryDirs: []
  });

  it("two conversations load and clear skills independently over one catalog", () => {
    const root = new SkillService(settings()).addSkills([
      makeSkill(),
      makeSkill({
        id: "docs",
        name: "Docs",
        sourceDir: "/skills/docs",
        filePath: "/skills/docs/SKILL.md"
      })
    ]);
    const chatA = root.forSession();
    const chatB = root.forSession();

    expect(chatA.loadSkill("react-ui").success).toBe(true);
    expect(chatB.loadSkill("docs").success).toBe(true);
    expect(chatA.getActiveSkillSnapshots().map((s) => s.id)).toEqual(["react-ui"]);
    expect(chatB.getActiveSkillSnapshots().map((s) => s.id)).toEqual(["docs"]);

    chatA.clearSessionSkills();
    expect(chatA.hasSessionActiveSkills()).toBe(false);
    expect(chatB.getActiveSkillSnapshots().map((s) => s.id)).toEqual(["docs"]);
  });
});
