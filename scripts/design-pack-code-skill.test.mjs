import { cpSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { makeTempDirSync } from "@mokun/core/test-support";
import { BUILD_FROM_MOCKUP_BRIEF } from "../packages/runtime/src/design/design-handoff-brief.ts";
import {
  CODE_CRAFT_NOTES,
  CODE_REFERENCES,
  CODE_SKILL_ID,
  buildCodeSkillFiles,
  codeSurfaceFindings
} from "./design-pack-code-skill.mjs";
import {
  DESIGN_PACK_AUTHORED,
  OUTPUT_TYPE_SKILLS,
  hostDirectiveFindings,
  readFrontmatter
} from "./stage-design-pack.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const AUTHORED = path.join(ROOT, DESIGN_PACK_AUTHORED);
const PACK_SKILLS = Object.values(OUTPUT_TYPE_SKILLS);
const craft = (note) => `# ${note}\n`;

const build = (authored = AUTHORED) =>
  buildCodeSkillFiles({ authored, readCraft: craft, packSkills: PACK_SKILLS });

/** A copy of the authored sources with one file replaced. */
function authoredWith(rel, text) {
  const copy = makeTempDirSync("code-skill-authored-");
  for (const { from } of CODE_REFERENCES) {
    cpSync(path.join(AUTHORED, from), path.join(copy, from), { recursive: true });
  }
  cpSync(path.join(AUTHORED, "code-skill"), path.join(copy, "code-skill"), { recursive: true });
  writeFileSync(path.join(copy, rel), text);
  return copy;
}

describe("code surface design skill", () => {
  const files = build();

  it("is a model-invocable code skill that no other surface sees", () => {
    const { data } = readFrontmatter(files.get("SKILL.md"));
    expect(data.name).toBe(CODE_SKILL_ID);
    expect(data.mode).toBe("code");
    expect(data["disable-model-invocation"]).toBeUndefined();
    expect(data.owns_output).toBe("false");
    expect(data.description.length).toBeGreaterThan(40);
  });

  it("derives its references from the shared notes and the staged craft notes", () => {
    expect([...files.keys()].sort()).toEqual(
      [
        "SKILL.md",
        ...CODE_REFERENCES.map(({ from }) => `references/${path.basename(from)}`),
        ...CODE_CRAFT_NOTES.map((note) => `references/craft/${note}`)
      ].sort()
    );
    const shared = readFileSync(path.join(AUTHORED, "shared/critique.md"), "utf8");
    expect(files.get("references/critique.md")).toContain("## The report");
    expect(files.get("references/critique.md")).not.toBe(shared);
    expect(files.get("references/color-science.md")).toBe(
      readFileSync(path.join(AUTHORED, "parts/color-science.md"), "utf8")
    );
  });

  it("links every reference it names", () => {
    const body = files.get("SKILL.md");
    for (const rel of files.keys()) {
      if (rel === "SKILL.md" || rel.startsWith("references/craft/")) continue;
      expect(body, rel).toContain(rel);
    }
    for (const note of CODE_CRAFT_NOTES) expect(body, note).toContain(note);
  });

  it("names nothing the code surface lacks and carries no host directive", () => {
    for (const [rel, text] of files) {
      expect(codeSurfaceFindings(text, PACK_SKILLS), rel).toEqual([]);
      expect(hostDirectiveFindings(text), rel).toEqual([]);
    }
  });

  it("has the page-token rules a product mockup needs and none of the template ones", () => {
    const tokens = files.get("references/page-tokens.md");
    expect(tokens).toContain("Link, never copy or retype");
    expect(tokens).toContain("relative to the page");
    expect(tokens).not.toContain("__mokunColor");
    expect(tokens).not.toContain("A template's tokens");
    expect(tokens).not.toContain("slide deck");
  });

  it("carries the hand-off's build brief into the mockup flow", () => {
    const body = files.get("SKILL.md");
    expect(body).not.toContain("{{");
    expect(body).toContain(BUILD_FROM_MOCKUP_BRIEF.join("\n   "));
  });

  it("fails staging when the authored skill has no place for the build brief", () => {
    const body = readFileSync(path.join(AUTHORED, "code-skill/SKILL.md"), "utf8").replace(
      "   {{build-from-mockup-brief}}",
      ""
    );
    expect(() => build(authoredWith("code-skill/SKILL.md", body))).toThrow(
      /"build brief" matched 0 times/
    );
  });

  it("fails staging when a shared note no longer holds the text an edit replaces", () => {
    const changed = readFileSync(path.join(AUTHORED, "shared/anti-generic.md"), "utf8").replace(
      "(`workflow.md`, ground the design)",
      "(see the workflow)"
    );
    expect(() => build(authoredWith("shared/anti-generic.md", changed))).toThrow(
      /workflow pointer" matched 0 times/
    );
  });

  it("fails staging when a craft note is missing", () => {
    expect(() =>
      buildCodeSkillFiles({ authored: AUTHORED, readCraft: () => null, packSkills: PACK_SKILLS })
    ).toThrow(/craft note anti-ai-slop\.md is not staged/);
  });

  it("fails staging when finished text names an artifact tool or another pack skill", () => {
    const body = readFileSync(path.join(AUTHORED, "code-skill/SKILL.md"), "utf8");
    expect(() =>
      build(authoredWith("code-skill/SKILL.md", `${body}\nCall \`validate_artifact\`.\n`))
    ).toThrow(/names what the code surface lacks/);
    expect(() =>
      build(authoredWith("code-skill/SKILL.md", `${body}\nThen load design-deck.\n`))
    ).toThrow(/names what the code surface lacks/);
  });
});

describe("codeSurfaceFindings", () => {
  it("flags chat-only tools, paths and Design tab wording, not the design-system folder", () => {
    const text = [
      "Write the page to artifacts/home/index.html.",
      "Run `patch_artifact` on it.",
      "Tune it in the Design tab.",
      "Link design-system/tokens.css from the page.",
      "Load design-deck first."
    ].join("\n");
    expect(codeSurfaceFindings(text, ["design-deck"]).map((line) => line.split(":")[0])).toEqual([
      "1",
      "2",
      "3",
      "5"
    ]);
  });
});
