import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { makeTempDirSync } from "@mokun/core/test-support";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { setQuickLookForTest } from "../tools/document/quicklook-render.js";
import { prepareDesignSystemSetup } from "./design-sources-setup.js";
import type { RenderDeckPages } from "./design-system-office-render.js";
import { FIG_SAMPLE_STRUCTURE } from "./fixtures/figma/build-fig.js";
import {
  buildSampleTemplate,
  SAMPLE_PNG,
  type SampleTemplate
} from "./fixtures/office/build-template.js";

const layout = (name: string) => ({
  name,
  placeholders: [{ type: "title", name: "Title 1" }]
});

const SAMPLE: SampleTemplate = {
  title: "Northwind Sample",
  masters: [
    {
      placeholders: [
        {
          type: "title",
          name: "Title Placeholder 1",
          box: { x: 609_600, y: 274_320, cx: 10_972_800, cy: 1_143_000 }
        }
      ],
      layouts: ["Title Slide", "Agenda", "Section", "Two Content", "Closing"].map(layout)
    }
  ]
};

function templateFile(template: SampleTemplate, name = "northwind.potx"): string {
  const file = path.join(makeTempDirSync("design-setup-office-"), name);
  writeFileSync(file, buildSampleTemplate(template));
  return file;
}

const fakeRender: RenderDeckPages = async (_deck, pages) =>
  new Map(
    Array.from({ length: pages }, (_, index): [number, Uint8Array] => [index + 1, SAMPLE_PNG])
  );

beforeEach(() => {
  vi.stubEnv("MOKUN_LIBREOFFICE", "/nonexistent/soffice");
  setQuickLookForTest({ binary: "/nonexistent/qlmanage", timeoutMs: 1_000 });
});
afterEach(() => {
  vi.unstubAllEnvs();
  setQuickLookForTest(null);
});

describe("prepareDesignSystemSetup: PowerPoint templates", () => {
  it("reads a template into a draft folder, a read-only path and a bounded brief", async () => {
    const configDir = makeTempDirSync("mokun-design-source-config-");
    const template = templateFile(SAMPLE);
    const result = await prepareDesignSystemSetup(
      { name: "Northwind", officeFiles: [template] },
      { configDir, render: fakeRender }
    );
    expect(result.success).toBe(true);
    expect(result.readOnlyPaths).toHaveLength(1);
    const draft = result.readOnlyPaths[0]!;
    expect(draft.startsWith(path.join(configDir, "design-sources", "powerpoint"))).toBe(true);
    expect(readFileSync(path.join(draft, "template", "northwind.potx"))).toEqual(
      readFileSync(template)
    );
    expect(existsSync(path.join(draft, "office-template.json"))).toBe(true);
    expect(readdirSync(path.join(draft, "layouts"))).toHaveLength(5);
    expect(
      result.files.map((file) => path.basename(file).replace(/^[^.]*?-[0-9a-f]{8}-/, ""))
    ).toEqual([
      "powerpoint.md",
      "tokens.css",
      "office-template.json",
      "layout-01-title-slide.png",
      "layout-02-agenda.png",
      "layout-03-section.png"
    ]);
    expect(result.files.every((file) => existsSync(file))).toBe(true);
    expect(result.brief).toContain('PowerPoint template "Northwind Sample" (`northwind.potx`)');
    expect(result.brief).toContain("is the template (a sample deck's without its slides)");
    expect(result.brief).toContain(
      "When the file is a sample deck, `components/` and `components.json` hold each shown slide as an HTML snippet with a picture: curate them into a building kit"
    );
    expect(result.warnings).toEqual([]);
  });

  it("replaces an earlier draft of the same file and leaves no staging folder", async () => {
    const configDir = makeTempDirSync("mokun-design-source-config-");
    const template = templateFile(SAMPLE);
    const input = { name: "Northwind", officeFiles: [template] };
    const [first, second] = await Promise.all([
      prepareDesignSystemSetup(input, { configDir, render: fakeRender }),
      prepareDesignSystemSetup(input, { configDir, render: fakeRender })
    ]);
    expect(first.success && second.success).toBe(true);
    expect(second.readOnlyPaths).toEqual(first.readOnlyPaths);
    writeFileSync(path.join(first.readOnlyPaths[0]!, "stale.txt"), "old");
    const third = await prepareDesignSystemSetup(input, { configDir, render: fakeRender });
    expect(third.readOnlyPaths).toEqual(first.readOnlyPaths);
    expect(existsSync(path.join(third.readOnlyPaths[0]!, "stale.txt"))).toBe(false);
    const dir = path.join(configDir, "design-sources", "powerpoint");
    expect(readdirSync(dir).filter((name) => name.startsWith("."))).toEqual([]);
  });

  it("says when no renderer made layout pictures and still sets the template up", async () => {
    const configDir = makeTempDirSync("mokun-design-source-config-");
    const result = await prepareDesignSystemSetup(
      { name: "Northwind", officeFiles: [templateFile(SAMPLE)] },
      { configDir }
    );
    expect(result.success).toBe(true);
    expect(result.files.map((file) => path.extname(file))).toEqual([".md", ".css", ".json"]);
    expect(result.warnings).toEqual([expect.stringMatching(/^northwind\.potx: .+/)]);
  });

  it("turns a macro-enabled template into a warning and goes on with the rest", async () => {
    const configDir = makeTempDirSync("mokun-design-source-config-");
    const macro = templateFile({ ...SAMPLE, macro: true }, "macros.potm");
    const result = await prepareDesignSystemSetup(
      {
        name: "Northwind",
        officeFiles: [macro, templateFile(SAMPLE)],
        figFiles: [FIG_SAMPLE_STRUCTURE]
      },
      { configDir, render: fakeRender }
    );
    expect(result.success).toBe(true);
    expect(result.readOnlyPaths).toHaveLength(2);
    expect(result.warnings.filter((warning) => warning.startsWith("macros.potm: "))).toHaveLength(
      1
    );
    expect(result.warnings.some((warning) => warning.startsWith("northwind.potx: "))).toBe(false);
    expect(result.brief).not.toContain("macros.potm");
    expect(result.brief).toContain("Figma file");
    expect(result.brief).toContain("PowerPoint template");
  });

  it("warns about a file that is no template", async () => {
    const configDir = makeTempDirSync("mokun-design-source-config-");
    const notes = path.join(makeTempDirSync("design-setup-office-"), "notes.pptx");
    writeFileSync(notes, "not a zip");
    const result = await prepareDesignSystemSetup(
      { name: "Northwind", officeFiles: [notes] },
      { configDir }
    );
    expect(result.success).toBe(true);
    expect(result.readOnlyPaths).toEqual([]);
    expect(result.warnings).toEqual([expect.stringMatching(/^notes\.pptx: /)]);
  });
});
