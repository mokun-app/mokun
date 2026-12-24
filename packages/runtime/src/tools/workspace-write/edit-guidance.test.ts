import { describe, expect, it } from "vitest";
import {
  buildFileEditingPromptSection,
  editToolsForPath,
  pathKindHasSymbols,
  replaceLoopRecoveryHint,
  shouldDefaultIncludeAnchors,
  resolveIncludeAnchors,
  PRECISION_EDIT_TOOL_NAMES
} from "./edit-guidance.js";
import { buildSystemPrompt } from "../../agent/prompts/system-prompts.js";

describe("edit guidance", () => {
  it("steers whole-file profiles to sections without claiming tools are missing", () => {
    const section = buildFileEditingPromptSection("whole");
    expect(section).toContain("workspace_create");
    expect(section).toContain("workspace_append");
    expect(section).toContain("instead of using `workspace_replace`");
    // The code wire offers the full pool on every profile (code-surface-final).
    expect(section).not.toContain("not available");
  });

  it("prefers search/replace then symbol in replace-format prompt section", () => {
    const section = buildFileEditingPromptSection("replace");
    expect(section).toContain("search/replace strategy");
    expect(section).toContain("workspace_replace");
    expect(section).toContain("workspace_replace_symbol");
    expect(section).toContain("Do NOT default to Word§ anchors");
    expect(section).toContain("Recovery only");
    expect(section).toContain("workspace_edit_anchored");
  });

  it("never defaults include_anchors on replace/whole", () => {
    expect(shouldDefaultIncludeAnchors()).toBe(false);
    expect(shouldDefaultIncludeAnchors("replace")).toBe(false);
    expect(shouldDefaultIncludeAnchors("whole")).toBe(false);
  });

  it("defaults include_anchors on for hashline profiles", () => {
    expect(shouldDefaultIncludeAnchors("hashline")).toBe(true);
  });

  it("lets explicit include_anchors false win on hashline", () => {
    expect(resolveIncludeAnchors(false, "hashline")).toBe(false);
    expect(resolveIncludeAnchors(true, "replace")).toBe(true);
    expect(resolveIncludeAnchors(undefined, "hashline")).toBe(true);
    expect(resolveIncludeAnchors(undefined, "replace")).toBe(false);
  });

  it("documents hash-anchored editing for hashline format", () => {
    const section = buildFileEditingPromptSection("hashline");
    expect(section).toContain("hash-anchored strategy");
    expect(section).toContain("Word§");
    expect(section).toContain("workspace_replace");
    expect(section).toContain("include_anchors: false");
  });

  it("does not treat markup/data files as symbol-editable (C1)", () => {
    expect(pathKindHasSymbols("src/app.ts")).toBe(true);
    expect(pathKindHasSymbols("firma.html")).toBe(false);
    expect(pathKindHasSymbols("css/style.css")).toBe(false);
    expect(pathKindHasSymbols("data.json")).toBe(false);
    expect(pathKindHasSymbols("README.md")).toBe(false);
    expect(editToolsForPath("firma.html", "replace").allowSymbolEdit).toBe(false);
    expect(editToolsForPath("firma.html", "replace").suggestedTools).not.toContain(
      "workspace_replace_symbol"
    );
    expect(editToolsForPath("src/app.ts", "replace").allowSymbolEdit).toBe(true);
  });

  it("includes anchored recovery for capable models", () => {
    expect(replaceLoopRecoveryHint("replace")).toContain("include_anchors=true");
    expect(replaceLoopRecoveryHint("replace")).toContain("workspace_replace");
    expect(replaceLoopRecoveryHint("whole")).toContain("workspace_create");
  });

  it("lists all precision edit tools", () => {
    expect(PRECISION_EDIT_TOOL_NAMES.has("workspace_edit_anchored")).toBe(true);
    expect(PRECISION_EDIT_TOOL_NAMES.has("workspace_replace_symbol")).toBe(true);
    expect(PRECISION_EDIT_TOOL_NAMES.has("workspace_rename_symbol")).toBe(true);
    expect(PRECISION_EDIT_TOOL_NAMES.has("workspace_replace")).toBe(true);
  });
});

describe("buildSystemPrompt edit format", () => {
  it("injects search/replace guidance for capable coder models", () => {
    const prompt = buildSystemPrompt({
      workspaceSummary: "root: /tmp/project",
      cavemanLevel: "off",
      preferredEditFormat: "replace"
    });
    expect(prompt).toContain("search/replace strategy");
    expect(prompt).toContain("workspace_replace");
  });

  it("injects whole-file guidance for small local models", () => {
    const prompt = buildSystemPrompt({
      workspaceSummary: "root: /tmp/project",
      cavemanLevel: "off",
      preferredEditFormat: "whole"
    });
    expect(prompt).toContain("whole-file strategy");
    expect(prompt).toContain("instead of using `workspace_replace`");
  });

  it("teaches the hashline anchor shape and early range escalation", () => {
    const section = buildFileEditingPromptSection("hashline");
    expect(section).toContain("Kernel§<!DOCTYPE html>");
    expect(section).toContain("placeholder");
    expect(section).toContain("`anchor` + `end_anchor`");
    expect(section).toContain("Do not retype a large block");
  });
});
