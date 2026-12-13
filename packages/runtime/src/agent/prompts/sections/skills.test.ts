import { describe, expect, it } from "vitest";

import { buildSkillsSection, resolveSkillDescriptionCap } from "./skills.js";

describe("skills prompt composition", () => {
  it("permits the minimal composed workflow", () => {
    const prompt = buildSkillsSection([
      { name: "pdf", description: "Read PDFs" },
      { name: "slides", description: "Create presentations" }
    ]);
    expect(prompt).toContain("smallest set of skills");
    expect(prompt).toContain("state the order");
    expect(prompt).not.toContain("Select EXACTLY ONE skill");
  });

  it("keeps the trigger clause of a typical description", () => {
    const description =
      "Build on-brand slide decks as self-contained HTML with a light/dark toggle and bundled fonts. " +
      "Use when someone asks for a presentation, pitch deck, status deck, or wants content turned into slides.";
    const prompt = buildSkillsSection([{ name: "deck", description }]);
    expect(prompt).toContain("Use when someone asks for a presentation");
  });

  it("lists every skill by name even for a large install", () => {
    const skills = Array.from({ length: 200 }, (_, i) => ({
      name: `skill-${String(i).padStart(3, "0")}`,
      description: `${"Long description text ".repeat(40)}Use when case ${i}.`
    }));
    const prompt = buildSkillsSection(skills);
    for (const skill of skills) expect(prompt).toContain(`\`${skill.name}\``);
    expect(prompt).not.toContain("more installed skill");
  });

  it("shares the description budget fairly — short entries donate to long ones", () => {
    expect(resolveSkillDescriptionCap([50, 60, 70])).toBe(400);
    const cap = resolveSkillDescriptionCap([...Array(10).fill(40), ...Array(40).fill(2_000)]);
    // (12_000 − 10·40) / 40 = 290 — everyone long gets the same share.
    expect(cap).toBe(290);
    expect(resolveSkillDescriptionCap(Array(1_000).fill(500))).toBe(80);
  });

  it("is byte-stable for the same input and flattens multi-line descriptions", () => {
    const skills = [
      { name: "a", description: "First line.\n  Use when the user asks for a." },
      { name: "b", description: "x".repeat(900) }
    ];
    const first = buildSkillsSection(skills);
    expect(buildSkillsSection(skills)).toBe(first);
    expect(first).toContain("- `a` — First line. Use when the user asks for a.");
    expect(first).toMatch(/- `b` — x{399}…/);
  });

  it("keys each entry by its loadable id and adds the name only when it says more", () => {
    const prompt = buildSkillsSection([
      { id: "alpha:review", name: "review", description: "Alpha review." },
      { id: "beta:review", name: "review", description: "Beta review." },
      { id: "hook-development", name: "Hook Development", description: "Hooks." },
      { id: "pdf-tools", name: "PDF Toolkit", description: "PDFs." }
    ]);
    expect(prompt).toContain("- `alpha:review` — Alpha review.");
    expect(prompt).toContain("- `beta:review` — Beta review.");
    expect(prompt).toContain("- `hook-development` — Hooks.");
    expect(prompt).toContain("- `pdf-tools` (PDF Toolkit) — PDFs.");
    expect(prompt).toContain("pass the id in backticks");
  });

  it("still renders a baseline persisted before ids were listed", () => {
    expect(buildSkillsSection([{ name: "React UI", description: "x" }])).toContain(
      "- `React UI` — x"
    );
  });
});
