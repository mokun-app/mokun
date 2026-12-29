import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { PAGE_DRAFTING_RULE } from "./page-drafting-rule.js";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { afterEach, describe, expect, it } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { PROTOTYPE_TEMPLATE_NOTE as STAGED_PROTOTYPE_NOTE } from "../../../../scripts/design-pack-prototype-shell.mjs";
import { ARTIFACT_LIBRARY_HOSTS } from "../tools/artifact/artifact-network-policy.js";
import { chatWorkspaceSummaryHead } from "../chat/chat-workspace-summary.js";
import { readSkillMetadata } from "../skills/skill-metadata.js";
import { skillOwnsVisualOutput } from "../skills/skill-output-policy.js";
import { PHOSPHOR_ICON_NAMES } from "../tools/phosphor-icon-names.generated.js";
import {
  designFactProblem,
  designPackSkillDir,
  designProjectAdmissibleSkillIds,
  designProjectSkillIds,
  PROTOTYPE_TEMPLATE_NOTE,
  readDesignPackCatalog,
  resetDesignPackCacheForTests
} from "./design-pack.js";
import { resolveDesignPackDir } from "../utils/design-pack-dir.js";
import { writeProjectDesignSystem } from "./design-pack-system-write.js";
import {
  DESIGN_OUTPUT_TYPE_PRESENTATION,
  designProjectSummaryLine,
  normalizeDesignProjectFact
} from "../tools/artifact/design-project.js";
import { DESIGN_OUTPUT_TYPES } from "../contracts/design-output-type.js";

const AUTHORED = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../design-pack");

function stagedPack(): string {
  const dir = makeTempDirSync("design-pack-");
  const index = {
    schemaVersion: 1,
    outputTypes: Object.fromEntries(
      DESIGN_OUTPUT_TYPES.map((t) => [t, { skill: `design-${t.replace("_", "-")}` }])
    ),
    templates: [
      {
        id: "mobile-app",
        outputType: "app_mockup",
        skill: "design-app-mockup",
        title: "Mobile App",
        description: "Phone screen",
        guide: "templates/mobile-app/GUIDE.md"
      },
      {
        id: "settings",
        outputType: "app_mockup",
        skill: "design-app-mockup",
        title: "Settings",
        guide: "templates/settings/GUIDE.md",
        example: "templates/settings/example.html",
        prototype: true
      },
      { id: "broken", outputType: "poster", skill: "x" }
    ],
    designSystems: [
      { id: "minimal", title: "Minimal", category: "", summary: "", swatches: ["#111111", "red"] },
      { id: "acme", title: "Acme", category: "Fintech", summary: "", swatches: [] },
      { id: "odd", title: "Odd", category: "", summary: "", swatches: [] }
    ]
  };
  writeFileSync(path.join(dir, "index.json"), JSON.stringify(index));
  mkdirSync(path.join(dir, "skills", "design-app-mockup"), { recursive: true });
  writeFileSync(path.join(dir, "skills", "design-app-mockup", "SKILL.md"), "---\nname: x\n---\n");
  mkdirSync(path.join(dir, "design-systems", "minimal"), { recursive: true });
  writeFileSync(path.join(dir, "design-systems", "minimal", "DESIGN.md"), "# Minimal\n");
  writeFileSync(path.join(dir, "design-systems", "minimal", "tokens.css"), ":root{--bg:#fff}");
  writeFileSync(path.join(dir, "design-systems", "minimal", "manifest.json"), "{}");
  mkdirSync(path.join(dir, "design-systems", "minimal", "fonts"), { recursive: true });
  writeFileSync(path.join(dir, "design-systems", "minimal", "fonts", "a.woff2"), "w");
  mkdirSync(path.join(dir, "design-systems", "minimal", "assets", "logos"), { recursive: true });
  writeFileSync(
    path.join(dir, "design-systems", "minimal", "assets", "logos", "mark.svg"),
    "<svg/>"
  );
  return dir;
}

afterEach(() => resetDesignPackCacheForTests());

describe("design project fact", () => {
  it("keeps only a known output type and well-formed pack ids", () => {
    expect(
      normalizeDesignProjectFact({ outputType: "deck", template: "../x", designSystem: "a" })
    ).toEqual({ outputType: "deck", designSystem: "a" });
    expect(normalizeDesignProjectFact({ outputType: "poster" })).toBeNull();
    expect(normalizeDesignProjectFact("deck")).toBeNull();
  });

  it("has one authored skill per output type (mirrors the stager's OUTPUT_TYPE_SKILLS)", async () => {
    const skills = readdirSync(path.join(AUTHORED, "skills")).sort();
    expect(skills).toEqual(DESIGN_OUTPUT_TYPES.map((t) => `design-${t.replace("_", "-")}`).sort());
    const stager = path.resolve(AUTHORED, "../../../scripts/stage-design-pack.mjs");
    const { OUTPUT_TYPE_SKILLS } = (await import(pathToFileURL(stager).href)) as {
      OUTPUT_TYPE_SKILLS: Record<string, string>;
    };
    expect(Object.keys(OUTPUT_TYPE_SKILLS)).toEqual([...DESIGN_OUTPUT_TYPES]);
  });

  it("pack skills never own their output: pages land in artifacts/ for the preview", () => {
    for (const skill of readdirSync(path.join(AUTHORED, "skills"))) {
      const meta = readSkillMetadata(path.join(AUTHORED, "skills", skill, "SKILL.md"), {
        source: "builtin"
      });
      expect(meta, skill).not.toBeNull();
      expect(skillOwnsVisualOutput(meta!), skill).toBe(false);
      expect(meta!.modelInvocable, skill).toBe(false);
    }
  });

  it("renders a stable summary line, and none for plain chat projects", () => {
    const line = designProjectSummaryLine({
      outputType: "app_mockup",
      template: "mobile-app",
      designSystem: "minimal"
    });
    expect(line).toContain("app mockup");
    expect(line).toContain("artifacts/mobile-app/mobile-app.html");
    expect(line).toContain("templates/mobile-app/GUIDE.md");
    expect(line).toContain("minimal");
    // A seeded design names where its page came from: opening it sends no message of its own.
    expect(
      designProjectSummaryLine({
        outputType: "deck",
        origin: {
          kind: "chat",
          projectId: "p-1",
          ref: "artifacts/pitch/pitch.html",
          title: "Pitch"
        }
      })
    ).toContain("Started from the page “Pitch” copied in from a chat");
    expect(
      designProjectSummaryLine({
        outputType: "website",
        origin: { kind: "workspace", path: "/work/shop", ref: "docs/pricing.html" }
      })
    ).toContain("Started from the page docs/pricing.html of the attached code workspace");
    expect(designProjectSummaryLine({ outputType: "website" })).not.toContain("Started from");
    const head = (design?: Parameters<typeof designProjectSummaryLine>[0]) =>
      chatWorkspaceSummaryHead({
        projectName: "P",
        memoryEnabled: false,
        ...(design ? { design } : {})
      });
    expect(head().some((l) => l.startsWith("Design project"))).toBe(false);
    expect(head({ outputType: "deck" })[3]).toMatch(/^Design project \(output: slide deck\)/);
    expect(head()).not.toContain(PAGE_DRAFTING_RULE);
    expect(head({ outputType: "deck" })[4]).toBe(PAGE_DRAFTING_RULE);
  });
});

describe("design pack catalog", () => {
  it("resolves the explicit dir first, else the bundle resources", () => {
    const dir = stagedPack();
    expect(resolveDesignPackDir({ MOKUN_DESIGN_PACK_DIR: dir })).toBe(dir);
    const resources = makeTempDirSync("resources-");
    mkdirSync(path.join(resources, "runtime", "design-pack"), { recursive: true });
    writeFileSync(path.join(resources, "runtime", "design-pack", "index.json"), "{}");
    expect(resolveDesignPackDir({ MOKUN_RESOURCES: resources })).toBe(
      path.join(resources, "runtime", "design-pack")
    );
    expect(resolveDesignPackDir({})).toBeNull();
  });

  it("names a prototype template in the craft list as the staged skill lists name it", () => {
    expect(PROTOTYPE_TEMPLATE_NOTE).toBe(STAGED_PROTOTYPE_NOTE);
  });

  it("parses defensively and reports a missing pack as unavailable", () => {
    const catalog = readDesignPackCatalog(stagedPack());
    expect(catalog.available).toBe(true);
    expect(catalog.templates.map((t) => t.id)).toEqual(["mobile-app", "settings"]);
    expect(catalog.templates.map((t) => t.prototype)).toEqual([undefined, true]);
    expect(catalog.designSystems[0]?.swatches).toEqual(["#111111"]);
    expect(catalog.designSystems.map((s) => [s.id, s.category])).toEqual([
      ["minimal", ""],
      ["acme", "Fintech"],
      ["odd", ""]
    ]);
    expect(catalog.outputTypes.find((t) => t.id === "deck")).toMatchObject({
      skill: "design-deck",
      title: "Slides",
      icon: "presentation-chart"
    });
    const missing = readDesignPackCatalog(null);
    expect(missing.available).toBe(false);
    // Creating a design never depends on the pack: every type, without a skill.
    expect(missing.outputTypes.map((t) => [t.id, t.skill])).toEqual(
      DESIGN_OUTPUT_TYPES.map((id) => [id, ""])
    );
    expect(missing.outputTypes[0]).toMatchObject({ id: "auto", title: "Auto", icon: "sparkle" });
    expect(missing.defaultOutputType).toBe("auto");
    expect(catalog.defaultOutputType).toBe("auto");
  });

  it("serves a title, a catalog icon and a one-sentence tile description per type", () => {
    for (const entry of readDesignPackCatalog(stagedPack()).outputTypes) {
      expect(entry.title, entry.id).toMatch(/\S/);
      expect(PHOSPHOR_ICON_NAMES.has(`ph-${entry.icon}`), `${entry.id}: ${entry.icon}`).toBe(true);
      expect(entry.description, entry.id).toMatch(/^\p{Lu}.*\.$/u);
      expect(entry.description.length, entry.id).toBeLessThanOrEqual(72);
    }
    expect(DESIGN_OUTPUT_TYPE_PRESENTATION.app_mockup.title).toBe("Mobile app");
  });

  it("admits every other type's skill to load_skill in an auto project only", () => {
    const dir = stagedPack();
    const admissible = designProjectAdmissibleSkillIds({ outputType: "auto" }, dir);
    expect(admissible).toContain("design-deck");
    expect(admissible).toContain("design-object-3d");
    expect(admissible).not.toContain("design-auto");
    expect(designProjectSkillIds({ outputType: "auto" }, dir)).toEqual(["design-auto"]);
    expect(designProjectAdmissibleSkillIds({ outputType: "deck" }, dir)).toEqual([]);
    expect(designProjectAdmissibleSkillIds({ outputType: "auto" }, null)).toEqual([]);
  });

  it("finds the skill dir of a staged output type only", () => {
    const dir = stagedPack();
    expect(designPackSkillDir("app_mockup", dir)).toBe(
      path.join(dir, "skills", "design-app-mockup")
    );
    expect(designPackSkillDir("deck", dir)).toBeNull();
  });

  it("refuses templates of another output type and unknown design systems", () => {
    const catalog = readDesignPackCatalog(stagedPack());
    expect(
      designFactProblem({ outputType: "app_mockup", template: "mobile-app" }, catalog)
    ).toBeNull();
    expect(designFactProblem({ outputType: "deck", template: "mobile-app" }, catalog)).toMatch(
      /not deck/
    );
    expect(designFactProblem({ outputType: "deck", designSystem: "nope" }, catalog)).toMatch(
      /unknown design system/
    );
    expect(
      designFactProblem({ outputType: "deck", template: "x" }, readDesignPackCatalog(null))
    ).toBeNull();
  });

  it("copies DESIGN.md into a project, never over a user file unless asked", () => {
    const dir = stagedPack();
    const project = makeTempDirSync("project-");
    expect(writeProjectDesignSystem(project, "minimal", { overwrite: false, dir })).toBe(true);
    writeFileSync(path.join(project, "DESIGN.md"), "mine");
    expect(writeProjectDesignSystem(project, "minimal", { overwrite: false, dir })).toBe(false);
    expect(readFileSync(path.join(project, "DESIGN.md"), "utf8")).toBe("mine");
    mkdirSync(path.join(project, "design-system"), { recursive: true });
    writeFileSync(path.join(project, "design-system", "imported.css"), "x");
    expect(writeProjectDesignSystem(project, "minimal", { overwrite: true, dir })).toBe(true);
    expect(readFileSync(path.join(project, "DESIGN.md"), "utf8")).toBe("# Minimal\n");
    // Its token stylesheet, fonts and logos ship with it; the earlier system's files go.
    expect(readdirSync(path.join(project, "design-system")).sort()).toEqual([
      "assets",
      "fonts",
      "tokens.css"
    ]);
    expect(existsSync(path.join(project, "design-system", "assets", "logos", "mark.svg"))).toBe(
      true
    );
    expect(readFileSync(path.join(project, "design-system", "tokens.css"), "utf8")).toContain(
      "--bg"
    );
    expect(existsSync(path.join(project, "design-system", "fonts", "a.woff2"))).toBe(true);
    expect(writeProjectDesignSystem(project, "unknown", { overwrite: true, dir })).toBe(false);
  });
});

describe("authored pack hosts", () => {
  // The viewer, the render check and the exports load scripts, styles and
  // fonts only from the artifact library hosts: a doc that names another host
  // sends the model to a page that renders nothing.
  it("names only artifact library hosts in its docs and starters", () => {
    const files = (readdirSync(AUTHORED, { recursive: true }) as string[]).filter((rel) =>
      /\.(md|html)$/.test(rel)
    );
    expect(files.length).toBeGreaterThan(5);
    const offenders = files.flatMap((rel) =>
      // An XML namespace (an SVG's xmlns) is an identifier, never fetched.
      [
        ...readFileSync(path.join(AUTHORED, rel), "utf8")
          .replace(/http:\/\/www\.w3\.org\/(?:2000\/svg|1999\/xlink|1999\/xhtml)/g, "")
          .matchAll(/https?:\/\/([a-z0-9.-]+)/gi)
      ]
        .map((match) => match[1]!.toLowerCase())
        .filter((host) => !ARTIFACT_LIBRARY_HOSTS.includes(host))
        .map((host) => `${rel} -> ${host}`)
    );
    expect(offenders).toEqual([]);
  });
});
