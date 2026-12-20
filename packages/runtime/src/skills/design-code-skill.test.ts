import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { CHAT_SURFACE_ARTIFACT_TOOL_SET } from "../agent/artifact-tool-names.js";
import {
  CODE_MODE_LEGACY_FRONTDOOR_EXCLUSIONS,
  CODE_MODE_NON_CODING_EXCLUSIONS
} from "../agent/code-surface-policy.js";
import { CHAT_PROJECT_ONLY_TOOLS, selectCodeModeBuiltinTools } from "../agent/prepare-tools.js";
import { resetDesignPackCacheForTests } from "../design/design-pack.js";
import { BUILTIN_TOOLS } from "../tools/agent-tools.js";
import { clearSkillCache } from "./lazy-loader.js";
import { SkillService } from "./service.js";
import { APP_HELP_SKILL_ID } from "../app-help/app-help-skill.js";

const SCRIPTS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../../scripts");
const AUTHORED = path.resolve(SCRIPTS, "../packages/runtime/design-pack");

type CodeSkillModule = {
  CODE_SKILL_ID: string;
  buildCodeSkillFiles: (input: {
    authored: string;
    readCraft: (note: string) => string | null;
    packSkills: string[];
  }) => Map<string, string>;
};

let codeSkill: CodeSkillModule;
let files: Map<string, string>;
const originalHome = process.env.HOME;
const originalPack = process.env.MOKUN_DESIGN_PACK_DIR;

beforeAll(async () => {
  codeSkill = (await import(
    pathToFileURL(path.join(SCRIPTS, "design-pack-code-skill.mjs")).href
  )) as CodeSkillModule;
  files = codeSkill.buildCodeSkillFiles({
    authored: AUTHORED,
    readCraft: (note) => `# ${note}\n`,
    packSkills: ["design-deck"]
  });
});

/** A staged pack holding the code skill and one Design tab skill (`mode: chat`, user-invoked only). */
function stagedPack(): string {
  const pack = makeTempDirSync("design-code-pack-");
  writeFileSync(path.join(pack, "index.json"), "{}");
  for (const [rel, text] of files) {
    const target = path.join(pack, "skills", codeSkill.CODE_SKILL_ID, rel);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, text);
  }
  const deck = path.join(pack, "skills", "design-deck");
  mkdirSync(deck, { recursive: true });
  writeFileSync(
    path.join(deck, "SKILL.md"),
    "---\nname: design-deck\ndescription: d\ndisable-model-invocation: true\nmode: chat\n---\nDeck.\n"
  );
  return pack;
}

function service(surface: "chat" | "code", project: string): SkillService {
  return new SkillService(
    {
      enabled: true,
      tokenBudget: 20_000,
      maxSkillsPerTurn: 5,
      discoveryDirs: []
    },
    project
  )
    .setSurfaceMode(surface)
    .discover();
}

beforeEach(() => {
  process.env.HOME = makeTempDirSync("design-code-home-");
  process.env.MOKUN_DESIGN_PACK_DIR = stagedPack();
  clearSkillCache();
  resetDesignPackCacheForTests();
});

afterEach(() => {
  process.env.HOME = originalHome;
  if (originalPack === undefined) delete process.env.MOKUN_DESIGN_PACK_DIR;
  else process.env.MOKUN_DESIGN_PACK_DIR = originalPack;
  clearSkillCache();
  resetDesignPackCacheForTests();
});

describe("design-code skill on the two surfaces", () => {
  it("is offered to the model in code mode, next to no Design tab skill", () => {
    const ids = service("code", makeTempDirSync("design-code-project-"))
      .listCatalogEntries()
      .map((entry) => entry.id)
      .filter((id) => id !== APP_HELP_SKILL_ID);
    expect(ids).toEqual(["design-code"]);
  });

  it("is absent from the chat catalog and cannot be loaded there", () => {
    const chat = service("chat", makeTempDirSync("design-code-project-"));
    expect(chat.listCatalogEntries().map((entry) => entry.id)).not.toContain("design-code");
    const loaded = chat.loadSkill("design-code");
    expect(loaded.success).toBe(false);
    expect(loaded.message).toMatch(/not available in chat mode/);
  });

  it("loads by the model's own choice in code mode, renders its body and opens its references", () => {
    const code = service("code", makeTempDirSync("design-code-project-"));
    const loaded = code.loadSkill("design-code");
    expect(loaded).toMatchObject({ success: true, skillId: "design-code" });
    const bodies = code.renderActiveBodies();
    expect(bodies.map((body) => body.id)).toEqual(["design-code"]);
    expect(bodies[0]!.text).toContain("# Design in a repository");
    expect(code.getActiveSkillPaths().map((skill) => skill.id)).toEqual(["design-code"]);
    expect(code.getActiveSkillOutputPolicy().suppressArtifactTools).toBe(false);
  });

  it("keeps the Design tab's type skills out of code mode", () => {
    const code = service("code", makeTempDirSync("design-code-project-"));
    expect(code.loadSkill("design-deck").success).toBe(false);
  });
});

describe("design-code skill text", () => {
  const offered = new Set(selectCodeModeBuiltinTools(BUILTIN_TOOLS).map((t) => t.function.name));
  const unreachable = [
    ...BUILTIN_TOOLS.map((t) => t.function.name),
    ...CODE_MODE_LEGACY_FRONTDOOR_EXCLUSIONS,
    ...CODE_MODE_NON_CODING_EXCLUSIONS,
    ...CHAT_PROJECT_ONLY_TOOLS,
    ...CHAT_SURFACE_ARTIFACT_TOOL_SET
  ].filter((name) => !offered.has(name));

  it("names only tools the code surface offers", () => {
    for (const [rel, text] of files) {
      const hits = unreachable.filter((name) =>
        new RegExp(`(?<![\\w-])${name}(?![\\w-])`, "u").test(text)
      );
      expect(hits, rel).toEqual([]);
    }
    const body = files.get("SKILL.md") ?? "";
    for (const tool of [
      "shell_start",
      "shell_exec",
      "workspace_ls",
      "workspace_search",
      "workspace_read",
      "workspace_browser_verify",
      "browser",
      "read_skill_file"
    ]) {
      expect(offered.has(tool), tool).toBe(true);
      expect(body, tool).toContain(`\`${tool}\``);
    }
  });

  it("stages a rewritten verification note, not the chat one", () => {
    const shared = readFileSync(path.join(AUTHORED, "shared/verification.md"), "utf8");
    expect(files.get("references/verification.md")).not.toBe(shared);
    expect(files.get("references/verification.md")).not.toContain("render check");
  });
});
