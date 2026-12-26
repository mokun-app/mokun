import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { ARTIFACT_CRAFT_FAMILIES } from "../../../design/artifact-craft-policy.js";
import {
  PROTOTYPE_TEMPLATE_NOTE,
  resetDesignPackCacheForTests
} from "../../../design/design-pack.js";
import type { ServingClass } from "../../../agent/task-harness/task-harness-types.js";
import type { DesignMediumEntryDeps } from "../../../design/design-medium-entry.js";
import { DESIGN_OUTPUT_TYPES } from "../../../contracts/design-output-type.js";
import { SkillService } from "../../../skills/service.js";
import { ARTIFACT_INSPECT_TOOL_SCHEMAS } from "../artifact-inspect-tool-schemas.js";
import { handleGetArtifactCraft } from "./artifact-template-handlers.js";
import { handleSkillLoaderTool } from "./skill-loader-tool-handlers.js";

const SESSION_ID = "6f1c2f30-9d1b-4c53-8a56-6a2d3d6b0b11";
const SECTION_LINE = "Keep one idea per slide and name its job before drawing it.";

function section(title: string, lines = 24): string {
  return [`## ${title}`, "", ...Array.from({ length: lines }, () => SECTION_LINE), ""].join("\n");
}

const DECK_BODY = [
  "# Slide deck",
  "",
  "Build the deck as one HTML page on the stage.",
  "",
  "## Files in this skill",
  "",
  "- `references/deck-craft.md` — read it before the first draft.",
  "- `references/motion.md`, `references/missing.md` — rhythm and easing.",
  "- `scripts/render.sh` runs the export.",
  "- `references/palette.md`.",
  "",
  section("Before you build"),
  section("Slide types"),
  section("Verification"),
  "## Tools",
  "",
  "Export the notes with `create_document`.",
  "Check the page in the preview.",
  ""
].join("\n");

const DASHBOARD_BODY = [
  "# Dashboard",
  "",
  "Call `get_artifact_craft` with family `dashboard` once for the spec conventions.",
  ""
].join("\n");

interface Pack {
  dir: string;
  service: SkillService;
}

function writeSkill(dir: string, id: string, body: string): void {
  const root = path.join(dir, "skills", id);
  mkdirSync(path.join(root, "references"), { recursive: true });
  writeFileSync(
    path.join(root, "SKILL.md"),
    `---\nname: ${id}\ndescription: Pack skill ${id}\ndisable-model-invocation: true\nmode: chat\n---\n${body}`
  );
}

function stagePack(): Pack {
  const dir = makeTempDirSync("mokun-medium-pack-");
  writeFileSync(
    path.join(dir, "index.json"),
    JSON.stringify({
      schemaVersion: 1,
      outputTypes: { deck: { skill: "design-deck" }, dashboard: { skill: "design-dashboard" } },
      templates: [
        {
          id: "launch",
          outputType: "deck",
          skill: "design-deck",
          title: "Launch keynote",
          guide: "templates/launch/GUIDE.md"
        },
        {
          id: "dash",
          outputType: "dashboard",
          skill: "design-dashboard",
          title: "Ops board",
          guide: "templates/dash/GUIDE.md",
          prototype: true
        }
      ]
    })
  );
  writeSkill(dir, "design-deck", DECK_BODY);
  writeSkill(dir, "design-dashboard", DASHBOARD_BODY);
  const deckRoot = path.join(dir, "skills", "design-deck");
  writeFileSync(path.join(deckRoot, "references", "deck-craft.md"), "# Deck craft\nOne idea.\n");
  writeFileSync(path.join(deckRoot, "references", "palette.md"), "# Palette\n");
  writeFileSync(path.join(deckRoot, "references", "motion.md"), "# Motion\nEase out.\n");
  mkdirSync(path.join(deckRoot, "scripts"), { recursive: true });
  writeFileSync(path.join(deckRoot, "scripts", "render.sh"), "echo render\n");

  const service = new SkillService({
    enabled: true,
    tokenBudget: 32_000,
    maxSkillsPerTurn: 5,
    discoveryDirs: []
  }).setSurfaceMode("chat");
  service.addSkills(
    ["design-deck", "design-dashboard"].map((id) => ({
      id,
      name: id,
      description: `Pack skill ${id}`,
      content: "",
      mode: "chat" as const,
      modelInvocable: false,
      sourceDir: path.join(dir, "skills", id),
      source: "builtin" as const,
      priority: "normal" as const,
      filePath: path.join(dir, "skills", id, "SKILL.md"),
      assetFiles: [],
      slashCommand: undefined,
      references: undefined
    }))
  );
  return { dir, service };
}

function entryDeps(
  pack: Pack,
  options: { enabled?: boolean; servingClass?: ServingClass } = {}
): DesignMediumEntryDeps {
  return {
    enabled: () => options.enabled ?? true,
    openSkill: (id) => pack.service.openSkill(id),
    servingClass: () => options.servingClass ?? "hosted"
  };
}

/** A plain chat project (a manifest without a design fact) and the chat folder inside it. */
function chatWorkspace(options: { design?: string; designSystem?: boolean } = {}): string {
  const project = makeTempDirSync("mokun-medium-chat-");
  const chat = path.join(project, "chats", SESSION_ID);
  mkdirSync(chat, { recursive: true });
  writeFileSync(
    path.join(project, ".mokun-chat-project.json"),
    JSON.stringify({
      id: "p",
      ...(options.design ? { design: { outputType: options.design } } : {})
    })
  );
  if (options.designSystem) writeFileSync(path.join(project, "DESIGN.md"), "# Harbor\n");
  return chat;
}

const call = (
  args: Record<string, unknown>,
  workspace: string,
  deps?: DesignMediumEntryDeps
): Record<string, any> =>
  JSON.parse(handleGetArtifactCraft(args, workspace, deps)) as Record<string, any>;

let pack: Pack;

beforeEach(() => {
  pack = stagePack();
  vi.stubEnv("MOKUN_DESIGN_PACK_DIR", pack.dir);
  resetDesignPackCacheForTests();
});

afterEach(() => {
  vi.unstubAllEnvs();
  resetDesignPackCacheForTests();
});

describe("get_artifact_craft with the design medium entry switched off", () => {
  it("serves today's output for every family, alias and the list", () => {
    const workspace = chatWorkspace();
    const askings: Array<Record<string, unknown>> = [
      { list: true },
      {},
      ...ARTIFACT_CRAFT_FAMILIES.map((family) => ({ family })),
      { family: "deck" },
      { family: "website" },
      { medium: "dashboard" }
    ];
    for (const args of askings) {
      const today = call(args, workspace);
      expect(
        call(args, workspace, entryDeps(pack, { enabled: false })),
        JSON.stringify(args)
      ).toEqual(today);
      expect(today.skill_id).toBeUndefined();
    }
  });

  it("serves a self-hosted model today's output with the switch on", () => {
    const workspace = chatWorkspace();
    const today = call({ medium: "dashboard" }, workspace);
    for (const servingClass of ["local_capable", "local_fragile"] as const) {
      expect(call({ medium: "dashboard" }, workspace, entryDeps(pack, { servingClass }))).toEqual(
        today
      );
    }
  });

  it("never opens a skill", () => {
    const workspace = chatWorkspace();
    const openSkill = vi.fn(() => null);
    call({ medium: "deck" }, workspace, {
      enabled: () => false,
      openSkill,
      servingClass: () => "hosted"
    });
    expect(openSkill).not.toHaveBeenCalled();
  });
});

describe("get_artifact_craft as the design medium entry", () => {
  it("marks a template the pack stages as a multi-screen prototype", () => {
    const result = call({ medium: "dashboard" }, chatWorkspace(), entryDeps(pack));
    expect(result.templates).toEqual([
      `Ops board — templates/dash/GUIDE.md ${PROTOTYPE_TEMPLATE_NOTE}`
    ]);
  });

  it("returns the deck skill, its files, the template titles and the page marker", () => {
    const result = call({ medium: "deck" }, chatWorkspace(), entryDeps(pack));
    expect(result).toMatchObject({
      success: true,
      medium: "deck",
      skill_id: "design-deck",
      design_system: "none — commit to a small, consistent system and say so",
      marker: `Open every page of this medium with <html lang="…" data-mokun-medium="deck">`
    });
    expect(result.instructions).toContain("Build the deck as one HTML page on the stage.");
    expect(result.instructions).toContain("Verification");
    expect(result.truncated).toBeUndefined();
    expect(result.files).toEqual([
      { path: "references/deck-craft.md" },
      { path: "references/motion.md" },
      { path: "scripts/render.sh" },
      { path: "references/palette.md" }
    ]);
    expect(result.templates).toEqual(["Launch keynote — templates/launch/GUIDE.md"]);
    expect(Object.keys(result).indexOf("marker")).toBeLessThan(
      Object.keys(result).indexOf("instructions")
    );
  });

  it("answers the same on a second call and under the old argument name", () => {
    const workspace = chatWorkspace();
    const first = call({ medium: "deck" }, workspace, entryDeps(pack));
    expect(call({ medium: "deck" }, workspace, entryDeps(pack))).toEqual(first);
    expect(call({ family: "deck" }, workspace, entryDeps(pack))).toEqual(first);
  });

  it("names the project design system when the chat's project holds one", () => {
    const result = call({ medium: "deck" }, chatWorkspace({ designSystem: true }), entryDeps(pack));
    expect(result.design_system).toBe(
      "this chat's project has a design system — follow the [DESIGN SYSTEM] notice"
    );
  });

  it("scales the whole body with the live window", () => {
    const result = call({ medium: "deck" }, chatWorkspace(), entryDeps(pack));
    expect(result.truncated).toBeUndefined();
    expect(result.instructions.length).toBeGreaterThan(3_000);
  });

  it("carries the family doctrine a skill sends its reader to fetch", () => {
    const result = call({ medium: "dashboard" }, chatWorkspace(), entryDeps(pack));
    expect(result.skill_id).toBe("design-dashboard");
    expect(typeof result.craft).toBe("string");
    expect(result.craft).toContain("Dashboard craft");
    expect(call({ medium: "deck" }, chatWorkspace(), entryDeps(pack)).craft).toBeUndefined();
  });

  it("falls back to the craft doctrine without a pack skill for the medium", () => {
    const workspace = chatWorkspace();
    for (const asked of ["planner", "tracker", "html_presentation", "website", "auto", "list"]) {
      const result = call({ medium: asked }, workspace, entryDeps(pack));
      expect(result.skill_id, asked).toBeUndefined();
      expect(result, asked).toEqual(call({ medium: asked }, workspace));
    }
  });

  it("points a Design project's page medium at the skill it already holds and opens nothing", () => {
    const workspace = chatWorkspace({ design: "deck" });
    const openSkill = vi.fn(() => null);
    const deps = { enabled: () => true, openSkill, servingClass: () => "hosted" as const };
    const held = call({ medium: "deck" }, workspace, deps);
    expect(held.message).toContain("deck skill is already active");
    expect(held.craft).toBeUndefined();
    expect(call({ medium: "deck" }, workspace)).toEqual(held);
    expect(openSkill).not.toHaveBeenCalled();
  });

  it("keeps a Design project's family calls and spec-renderer media on the craft doctrine", () => {
    const workspace = chatWorkspace({ design: "deck" });
    expect(call({ family: "html_presentation" }, workspace).craft).toContain("presentation");
    expect(call({ medium: "wireframe" }, workspace).family).toBe("whiteboard");
  });

  it("sends an auto design to load the medium's skill", () => {
    const held = call({ medium: "deck" }, chatWorkspace({ design: "auto" }));
    expect(held.skill_id).toBe("design-deck");
    expect(held.message).toContain('load_skill "design-deck"');
  });
});

describe("a skill opened by the entry", () => {
  const read = (service: SkillService, args: Record<string, unknown>): Promise<string | null> =>
    handleSkillLoaderTool("read_skill_file", args, {
      getActiveSkillPaths: () => service.getActiveSkillPaths(),
      getReadableSkillPaths: () => service.getReadableSkillPaths()
    });

  it("is readable with read_skill_file once opened, by path and by skill_id", async () => {
    const before = await read(pack.service, { path: "references/deck-craft.md" });
    expect(before).toContain("No skill is active");

    call({ medium: "deck" }, chatWorkspace(), entryDeps(pack));
    expect(await read(pack.service, { path: "references/deck-craft.md" })).toContain("One idea.");
    expect(
      await read(pack.service, { skill_id: "design-deck", path: "references/motion.md" })
    ).toContain("Ease out.");
  });

  it("tells a reader with the entry switched on how to open the files again", async () => {
    const withEntry = (enabled: boolean): Promise<string | null> =>
      handleSkillLoaderTool(
        "read_skill_file",
        { path: "references/deck-craft.md" },
        {
          getReadableSkillPaths: () => pack.service.getReadableSkillPaths(),
          designMediumEntry: { enabled: () => enabled, servingClass: () => "hosted" }
        }
      );
    expect(await withEntry(true)).toContain("get_artifact_craft with its medium");
    expect(await withEntry(false)).not.toContain("get_artifact_craft");
  });

  it("never becomes an active body", () => {
    pack.service.prepareForPrompt({ maxPromptTokens: 65_536 });
    call({ medium: "deck" }, chatWorkspace(), entryDeps(pack));
    pack.service.prepareForPrompt({ maxPromptTokens: 65_536 });

    expect(pack.service.renderActiveBodies()).toEqual([]);
    expect(pack.service.getActiveSkillPaths()).toEqual([]);
    expect(pack.service.getReadableSkillPaths().map((skill) => skill.id)).toEqual(["design-deck"]);
  });

  it("stops being readable when the conversation's skills are cleared", async () => {
    call({ medium: "deck" }, chatWorkspace(), entryDeps(pack));
    pack.service.clearSessionSkills();
    expect(await read(pack.service, { path: "references/deck-craft.md" })).toContain(
      "No skill is active"
    );
  });

  it("is not opened for another conversation's view of the catalog", () => {
    const other = pack.service.forSession();
    call({ medium: "deck" }, chatWorkspace(), entryDeps(pack));
    expect(other.getReadableSkillPaths()).toEqual([]);
  });
});

describe("get_artifact_craft schema", () => {
  const schema = ARTIFACT_INSPECT_TOOL_SCHEMAS.find(
    (tool) => tool.function.name === "get_artifact_craft"
  )!.function;

  it("names every medium the entry serves and every craft family", () => {
    const text = `${schema.description} ${JSON.stringify(schema.parameters)}`;
    for (const medium of DESIGN_OUTPUT_TYPES) {
      if (medium === "auto" || medium === "design_system") continue;
      expect(text, medium).toContain(medium);
    }
    for (const family of ARTIFACT_CRAFT_FAMILIES) expect(text, family).toContain(family);
  });

  it("accepts both argument names, with no setting in the schema", () => {
    expect(Object.keys((schema.parameters as { properties: object }).properties)).toEqual([
      "medium",
      "family"
    ]);
  });
});
