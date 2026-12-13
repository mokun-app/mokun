import { describe, expect, it } from "vitest";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { makeTempDirSync } from "@mokun/core/test-support";

import { linkSkillText, linkStagedSkills } from "./design-pack-skill-links.mjs";

const FILES = [
  "SKILL.md",
  "references/workflow.md",
  "references/brand-and-facts.md",
  "references/craft/state-coverage.md",
  "references/craft/typography.md",
  "references/vendor/clip.js",
  "templates/poster/GUIDE.md",
  "fonts/README.md",
  "fonts/LICENSES.md"
];
const has = (rel) => FILES.includes(rel) || FILES.some((file) => file.startsWith(`${rel}/`));
const knownNames = new Set(["motion.md", "workflow.md", "typography.md"]);
const link = (text, file = "references/workflow.md") =>
  linkSkillText(text, { file, has, knownNames });

describe("linkSkillText", () => {
  it("rewrites a sibling reference, a nested one and a link target to skill-root paths", () => {
    const out = link(
      "See `brand-and-facts.md`, `craft/state-coverage.md#empty` and [vendor](vendor/clip.js)."
    );
    expect(out.text).toBe(
      "See `references/brand-and-facts.md`, `references/craft/state-coverage.md#empty` and [vendor](references/vendor/clip.js)."
    );
    expect(out.rewrites).toBe(3);
    expect(out.missing).toEqual([]);
  });

  it("is idempotent and leaves a path that resolves at the skill root alone", () => {
    const once = link("`references/brand-and-facts.md`, `craft/` and `SKILL.md`");
    expect(once.text).toBe("`references/brand-and-facts.md`, `references/craft/` and `SKILL.md`");
    expect(link(once.text)).toMatchObject({ text: once.text, rewrites: 0, missing: [] });
  });

  it("reports a missing pack path and a bare known name", () => {
    const out = link("Read `references/motion-rhythm.md`.\nThen `motion.md` and `library/x.md`.");
    expect(out.missing).toEqual([
      "references/workflow.md:1: references/motion-rhythm.md",
      "references/workflow.md:2: motion.md",
      "references/workflow.md:2: library/x.md"
    ]);
    expect(out.rewrites).toBe(0);
  });

  it("ignores workspace paths, unknown names, URLs, placeholders and variables", () => {
    const text =
      "`DESIGN.md` `tokens.css` `artifacts/<name>/index.html` `craft/arabic-hebrew-typography.md` " +
      "`https://example.test/a.md` `$ROOT/a.md` `src/*.css` `.mokun/mockups/` `../up.md` `two words.md`";
    expect(link(text)).toEqual({ text, rewrites: 0, missing: [] });
  });

  it("keeps a workspace name that also exists beside the file", () => {
    const withTokens = (rel) => has(rel) || rel === "references/tokens.css";
    const text = "`tokens.css`";
    expect(
      linkSkillText(text, { file: "references/workflow.md", has: withTokens, knownNames })
    ).toEqual({ text, rewrites: 0, missing: [] });
  });

  it("rewrites in a code fence only when the token resolves, and never reports there", () => {
    const text = "```md\nsee `brand-and-facts.md` and `references/gone.md`\n```";
    const out = link(text);
    expect(out.text).toBe(
      "```md\nsee `references/brand-and-facts.md` and `references/gone.md`\n```"
    );
    expect(out.missing).toEqual([]);
  });

  it("leaves the paths of a template guide alone", () => {
    const text =
      "Fonts sit in `assets/fonts/`; the page loads `fonts/README.md` and `workflow.md`.";
    const out = link(text, "templates/poster/GUIDE.md");
    expect(out.text).toBe(text);
    expect(out.rewrites).toBe(0);
  });
});

describe("linkStagedSkills", () => {
  function stagedPack() {
    const dest = makeTempDirSync("skill-links-");
    const put = (rel, text) => {
      mkdirSync(path.dirname(path.join(dest, rel)), { recursive: true });
      writeFileSync(path.join(dest, rel), text);
    };
    put("skills/a/SKILL.md", "Read `references/workflow.md`.");
    put("skills/a/references/workflow.md", "Next `verification.md`.");
    put("skills/a/references/verification.md", "Done.");
    put("skills/a/references/LICENSE-NOTE.md", "Keep `verification.md` as is.");
    put("skills/b/SKILL.md", "Read `references/workflow.md`.");
    put("skills/b/references/workflow.md", "Next `verification.md`.");
    return { dest, put };
  }

  it("rewrites the staged files, skips verbatim ones and counts what it changed", () => {
    const { dest } = stagedPack();
    const verbatim = new Set(["skills/a/references/LICENSE-NOTE.md"]);
    const out = linkStagedSkills(dest, verbatim);
    const read = (rel) => readFileSync(path.join(dest, rel), "utf8");
    expect(read("skills/a/references/workflow.md")).toBe("Next `references/verification.md`.");
    expect(read("skills/a/references/LICENSE-NOTE.md")).toBe("Keep `verification.md` as is.");
    expect(out.rewrites).toBe(1);
    expect(out.findings).toEqual(["skills/b/references/workflow.md:1: verification.md"]);
    expect(linkStagedSkills(dest, verbatim).rewrites).toBe(0);
  });
});
