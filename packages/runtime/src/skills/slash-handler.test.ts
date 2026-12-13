/**
 * Tests for skill slash command handler.
 */

import { describe, it } from "vitest";
import assert from "node:assert";
import { resolveSlashCommand, listSkills } from "./slash-handler.js";
import type { Skill } from "./types.js";

function makeSkill(overrides: Partial<Skill> = {}): Skill {
  return {
    id: overrides.id ?? "test-skill",
    name: overrides.name ?? "Test Skill",
    description: overrides.description ?? "",
    content: overrides.content ?? "",
    slashCommand: overrides.slashCommand,
    mode: overrides.mode,
    references: overrides.references,
    sourceDir: overrides.sourceDir ?? "/test",
    source: overrides.source ?? "project",
    priority: overrides.priority ?? "normal",
    filePath: overrides.filePath ?? "/test/SKILL.md",
    assetFiles: overrides.assetFiles ?? []
  };
}

describe("resolveSlashCommand", () => {
  it("matches skill by slash command", () => {
    const skills = [makeSkill({ id: "design", slashCommand: "/design" })];
    const result = resolveSlashCommand("/design", skills);
    assert.strictEqual(result.matched, true);
    assert.strictEqual(result.skill?.id, "design");
  });

  it("matches skill by id when no slash command", () => {
    const skills = [makeSkill({ id: "my-skill", slashCommand: undefined })];
    const result = resolveSlashCommand("/my-skill", skills);
    assert.strictEqual(result.matched, true);
    assert.strictEqual(result.skill?.id, "my-skill");
  });

  it("returns the invocation arguments, including multi-line text", () => {
    const skills = [makeSkill({ id: "deploy" })];
    assert.strictEqual(resolveSlashCommand("/deploy api staging", skills).arguments, "api staging");
    assert.strictEqual(resolveSlashCommand("/deploy", skills).arguments, "");
    assert.strictEqual(resolveSlashCommand("/deploy one\ntwo", skills).arguments, "one\ntwo");
  });

  it("returns not matched for unknown skill", () => {
    const skills = [makeSkill({ id: "design" })];
    const result = resolveSlashCommand("/unknown", skills);
    assert.strictEqual(result.matched, false);
    assert.strictEqual(result.skill, null);
  });

  it("matches a namespaced plugin skill and its unambiguous bare name", () => {
    const skills = [makeSkill({ id: "tools:lint" }), makeSkill({ id: "design" })];
    assert.strictEqual(resolveSlashCommand("/tools:lint fix", skills).skill?.id, "tools:lint");
    assert.strictEqual(resolveSlashCommand("/lint", skills).skill?.id, "tools:lint");
  });

  it("refuses an ambiguous bare plugin name and prefers a standalone id", () => {
    const skills = [makeSkill({ id: "a:lint" }), makeSkill({ id: "b:lint" })];
    const ambiguous = resolveSlashCommand("/lint", skills);
    assert.strictEqual(ambiguous.matched, false);
    assert.strictEqual(
      ambiguous.message,
      "Ambiguous skill: /lint matches /a:lint, /b:lint — use the full name."
    );
    const withStandalone = [...skills, makeSkill({ id: "lint" })];
    assert.strictEqual(resolveSlashCommand("/lint", withStandalone).skill?.id, "lint");
  });

  it("matches a legacy id persisted from the display-name era", () => {
    const skills = [makeSkill({ id: "hook-development", legacyIds: ["hook development"] })];
    assert.strictEqual(resolveSlashCommand("/hook-development", skills).matched, true);
  });

  it("handles payload", () => {
    const skills = [makeSkill({ id: "design" })];
    const result = resolveSlashCommand("/design make a logo", skills);
    assert.strictEqual(result.matched, true);
    assert.ok(result.message.includes("logo"));
  });

  it("lists available skills on unknown command", () => {
    const skills = [makeSkill({ id: "design" }), makeSkill({ id: "write" })];
    const result = resolveSlashCommand("/unknown", skills);
    assert.ok(result.message.includes("design"));
  });
});

describe("listSkills", () => {
  it("returns message when no skills", () => {
    const result = listSkills([]);
    assert.ok(result.includes("No skills installed"));
  });

  it("lists all skills with triggers", () => {
    const skills = [makeSkill({ id: "design", slashCommand: "/design" })];
    const result = listSkills(skills);
    assert.ok(result.includes("/design"));
    assert.ok(result.includes("1)"));
  });
});
