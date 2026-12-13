import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { phrase } from "../agent/presentation/display-catalog/render-phrase.js";
import { STEP_PROSE_EN } from "../agent/presentation/display-catalog/step-prose-en.js";
import { renderStepPhrase } from "../agent/presentation/display-catalog/step-phrases.js";
import { DISPLAY_LOCALES } from "../agent/presentation/display-locale.js";
import { localizeActionResult } from "../ipc/localized-state.js";
import { setQuickLookForTest } from "../tools/document/office-render.js";
import type { DesignPackCatalog } from "./design-pack.js";
import { importDesignSystemToLibrary } from "./design-system-library.js";
import { designWarning, warningsResult, type DesignWarningCode } from "./design-warning.js";
import { FIG_SAMPLE_STRUCTURE } from "./fixtures/figma/build-fig.js";
import { buildSampleTemplate } from "./fixtures/office/build-template.js";

const PACK: DesignPackCatalog = {
  available: true,
  outputTypes: [],
  defaultOutputType: "auto",
  templates: [],
  designSystems: []
};

const CODES = Object.keys(STEP_PROSE_EN)
  .filter((key) => key.startsWith("design.warning."))
  .map((key) => key.slice("design.warning.".length)) as DesignWarningCode[];

const library = (): string => path.join(makeTempDirSync("import-warnings-lib-"), "design-systems");

describe("design-system import warnings", () => {
  beforeEach(() => {
    vi.stubEnv("MOKUN_LIBREOFFICE", "/nonexistent/soffice");
    setQuickLookForTest({ binary: "/nonexistent/qlmanage", timeoutMs: 1_000 });
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    setQuickLookForTest(null);
  });

  it("carries a template's notes out of the import, typed", async () => {
    const file = path.join(makeTempDirSync("import-warnings-pptx-"), "brand.potx");
    writeFileSync(
      file,
      buildSampleTemplate({
        title: "Acme Template",
        masters: [
          {
            placeholders: [{ type: "title", name: "Title Placeholder 1" }],
            layouts: [
              { name: "Title Slide", placeholders: [{ type: "ctrTitle", name: "Title 1" }] }
            ]
          }
        ]
      })
    );
    const result = await importDesignSystemToLibrary(file, library(), PACK);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.warnings).toEqual([
      expect.objectContaining({
        code: "layout_pictures_failed",
        args: { detail: expect.any(String) },
        text: expect.stringMatching(/^The layouts have no pictures: /)
      })
    ]);
  });

  it("carries a Figma file's notes and none for a clean folder", async () => {
    const figma = await importDesignSystemToLibrary(FIG_SAMPLE_STRUCTURE, library(), PACK);
    expect(figma.ok && figma.warnings.map((warning) => warning.code)).toContain(
      "figma_fonts_missing"
    );
    const folder = path.join(makeTempDirSync("import-warnings-folder-"), "brand");
    mkdirSync(folder);
    writeFileSync(path.join(folder, "DESIGN.md"), "# Acme Brand\n\nWarm and quiet.");
    const clean = await importDesignSystemToLibrary(folder, library(), PACK);
    expect(clean).toMatchObject({ ok: true, warnings: [] });
  });

  it("words every code in every language, with its data and nothing left open", () => {
    expect(CODES.length).toBeGreaterThan(0);
    for (const code of CODES) {
      const key = `design.warning.${code}` as const;
      const template = STEP_PROSE_EN[key];
      // A function template (a plural) takes a count; a string names its data in braces.
      const args =
        typeof template === "string"
          ? Object.fromEntries(
              [...template.matchAll(/\{(\w+)\}/g)].map((match) => [match[1], "Sample"])
            )
          : { count: 3 };
      for (const locale of DISPLAY_LOCALES) {
        const text = renderStepPhrase(locale, phrase(key, args));
        expect(text, `${locale} ${code}`).toBeTruthy();
        expect(text, `${locale} ${code}`).not.toMatch(/[{}]/);
      }
    }
  });

  it("keeps the base sentence and localizes the texts for the caller's language", () => {
    const warnings = [
      designWarning("components_capped", { count: 40, total: 55 }),
      designWarning("vector_pictures")
    ];
    const result = { success: true, ...warningsResult(warnings) };
    const base = localizeActionResult("importDesignSystem", result, "en") as {
      warnings: Array<{ text: string }>;
      displayPhrases?: unknown;
    };
    expect(base.displayPhrases).toBeUndefined();
    expect(base.warnings[0]?.text).toBe("Only the first 40 of 55 shown slides became components.");
    const german = localizeActionResult("importDesignSystem", result, "de") as {
      warnings: Array<{ code: string; args?: unknown; text: string }>;
      displayPhrases?: unknown;
    };
    expect(german.displayPhrases).toBeUndefined();
    expect(german.warnings[0]).toEqual({
      code: "components_capped",
      args: { count: 40, total: 55 },
      text: "Nur die ersten 40 von 55 angezeigten Folien wurden zu Komponenten."
    });
    expect(german.warnings[1]?.text).toMatch(/^EMF\/WMF-Vektorbilder/);
  });

  it("sends no fields for a clean import", () => {
    expect(warningsResult([])).toEqual({});
    expect(warningsResult(undefined)).toEqual({});
  });
});
