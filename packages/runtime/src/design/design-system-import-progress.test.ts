import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { strToU8, zipSync } from "fflate";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { makeTempDirSync } from "@mokun/core/test-support";
import { setQuickLookForTest } from "../tools/document/quicklook-render.js";
import type { DesignPackCatalog } from "./design-pack.js";
import {
  createDesignImportProgressSlot,
  createDesignImportReporter,
  DESIGN_IMPORT_PHASES,
  type DesignSystemImportProgress
} from "./design-system-import-progress.js";
import { importDesignSystemToLibrary } from "./design-system-library.js";
import { buildSampleTemplate } from "./fixtures/office/build-template.js";
import { FIG_SAMPLE_STRUCTURE } from "./fixtures/figma/build-fig.js";

const PACK: DesignPackCatalog = {
  available: true,
  outputTypes: [],
  defaultOutputType: "auto",
  templates: [],
  designSystems: []
};

const tempDir = (label: string): string => makeTempDirSync(label);

function folderSource(): string {
  const root = tempDir("import-phases-folder-");
  mkdirSync(path.join(root, "fonts"));
  writeFileSync(path.join(root, "DESIGN.md"), "# Acme Brand\n\nWarm and quiet. Accent `#D9480F`.");
  writeFileSync(path.join(root, "fonts", "a.woff2"), "x");
  return root;
}

function markdownSource(): string {
  const file = path.join(tempDir("import-phases-markdown-"), "brand.md");
  writeFileSync(file, "# Acme Brand\n\nWarm and quiet.");
  return file;
}

function archiveSource(): string {
  const file = path.join(tempDir("import-phases-zip-"), "brand.zip");
  writeFileSync(file, zipSync({ "DESIGN.md": strToU8("# Acme Brand\n\nWarm and quiet.") }));
  return file;
}

function powerpointSource(): string {
  const file = path.join(tempDir("import-phases-pptx-"), "brand.potx");
  writeFileSync(
    file,
    buildSampleTemplate({
      title: "Acme Template",
      masters: [
        {
          placeholders: [{ type: "title", name: "Title Placeholder 1" }],
          layouts: [{ name: "Title Slide", placeholders: [{ type: "ctrTitle", name: "Title 1" }] }]
        }
      ]
    })
  );
  return file;
}

async function importWith(
  source: string,
  options: { preview: boolean }
): Promise<DesignSystemImportProgress[]> {
  const records: DesignSystemImportProgress[] = [];
  const report = createDesignImportReporter((progress) => records.push(progress), options);
  const library = path.join(tempDir("import-phases-library-"), "design-systems");
  const result = await importDesignSystemToLibrary(source, library, PACK, {
    report,
    ...(options.preview ? { preview: async () => true } : {})
  });
  expect(result.ok).toBe(true);
  return records;
}

describe("design-system import progress", () => {
  beforeEach(() => {
    vi.stubEnv("MOKUN_LIBREOFFICE", "/nonexistent/soffice");
    setQuickLookForTest({ binary: "/nonexistent/qlmanage", timeoutMs: 1_000 });
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    setQuickLookForTest(null);
  });

  it.each([
    ["a folder", folderSource, ["reading", "analyzing", "saving", "preview"]],
    ["a Markdown file", markdownSource, ["reading", "analyzing", "saving", "preview"]],
    ["a zip archive", archiveSource, ["unpacking", "analyzing", "saving", "preview"]],
    [
      "a Figma file",
      () => FIG_SAMPLE_STRUCTURE,
      ["converting_figma", "analyzing", "saving", "preview"]
    ],
    [
      "a PowerPoint template",
      powerpointSource,
      ["converting_template", "rendering_layouts", "analyzing", "saving", "preview"]
    ]
  ])(
    "walks %s through its own phases, each numbered in the plan",
    async (_kind, source, phases) => {
      const records = await importWith(source(), { preview: true });
      expect(records.map((entry) => entry.phase)).toEqual(phases);
      expect(records.map((entry) => entry.step)).toEqual(phases.map((_, index) => index + 1));
      expect(records.every((entry) => entry.steps === phases.length)).toBe(true);
    }
  );

  it("names the system once it is read, from the saving phase on", async () => {
    const records = await importWith(folderSource(), { preview: true });
    expect(records.map((entry) => entry.title)).toEqual([
      undefined,
      undefined,
      "Acme Brand",
      "Acme Brand"
    ]);
  });

  it("leaves the preview out of the plan when nothing draws one", async () => {
    const records = await importWith(archiveSource(), { preview: false });
    expect(records.map((entry) => entry.phase)).toEqual(["unpacking", "analyzing", "saving"]);
    expect(records.at(-1)).toMatchObject({ step: 3, steps: 3 });
  });

  it("reports nothing for a source it refuses", async () => {
    const records: DesignSystemImportProgress[] = [];
    const report = createDesignImportReporter((progress) => records.push(progress), {
      preview: true
    });
    const missing = path.join(tempDir("import-phases-missing-"), "nothing");
    const result = await importDesignSystemToLibrary(missing, tempDir("lib-"), PACK, { report });
    expect(result.ok).toBe(false);
    expect(records).toEqual([]);
  });

  it("keeps a failing preview from failing the import", async () => {
    const library = path.join(tempDir("import-phases-library-"), "design-systems");
    const result = await importDesignSystemToLibrary(archiveSource(), library, PACK, {
      preview: async () => {
        throw new Error("no browser");
      }
    });
    expect(result.ok).toBe(true);
  });
});

describe("design import phases", () => {
  it("are the ids the clients word (contracts/design-import-phases.json)", () => {
    const contract = JSON.parse(
      readFileSync(
        new URL("../../../../contracts/design-import-phases.json", import.meta.url),
        "utf8"
      )
    ) as { phases: string[] };
    expect([...DESIGN_IMPORT_PHASES]).toEqual(contract.phases);
  });
});

describe("design import reporter", () => {
  const collect = (preview = false) => {
    const records: DesignSystemImportProgress[] = [];
    const report = createDesignImportReporter((progress) => records.push(progress), { preview });
    return { records, report };
  };

  it("announces a phase only after the source kind fixed the plan, and not twice", () => {
    const { records, report } = collect();
    report.phase("reading");
    expect(records).toEqual([]);
    report.source("folder");
    report.phase("reading");
    report.phase("reading");
    expect(records).toEqual([{ phase: "reading", step: 1, steps: 3 }]);
  });

  it("clamps a measured fraction and rounds it down to a whole percent", () => {
    const { records, report } = collect();
    report.source("archive");
    for (const fraction of [-1, 0.337, 0.339, 2, Number.NaN]) report.phase("unpacking", fraction);
    expect(records.map((entry) => entry.fraction)).toEqual([0, 0.33, 1, undefined]);
  });

  it("ignores a phase its plan does not hold", () => {
    const { records, report } = collect(false);
    report.source("markdown");
    report.phase("preview");
    report.phase("rendering_layouts");
    expect(records).toEqual([]);
  });
});

describe("design import progress slot", () => {
  it("shows the running import's progress and clears it at the end, failing or not", async () => {
    let changes = 0;
    const slot = createDesignImportProgressSlot(() => (changes += 1));
    expect(slot.current()).toBeNull();
    const seen: Array<DesignSystemImportProgress | null> = [];
    await slot.run(
      async (report) => {
        report.source("markdown");
        report.phase("reading");
        seen.push(slot.current());
      },
      { preview: false }
    );
    expect(seen[0]).toMatchObject({ phase: "reading", step: 1, steps: 3 });
    expect(slot.current()).toBeNull();
    expect(changes).toBe(2);

    await expect(
      slot.run(
        async (report) => {
          report.source("markdown");
          report.phase("reading");
          throw new Error("refused");
        },
        { preview: false }
      )
    ).rejects.toThrow("refused");
    expect(slot.current()).toBeNull();
  });

  it("lets a newer import take over without the older one's end clearing it", async () => {
    const slot = createDesignImportProgressSlot(() => undefined);
    let finishFirst!: () => void;
    const firstDone = new Promise<void>((resolve) => (finishFirst = resolve));
    const first = slot.run(
      async (report) => {
        report.source("archive");
        report.phase("unpacking");
        await firstDone;
        report.phase("analyzing");
      },
      { preview: false }
    );
    const second = slot.run(
      async (report) => {
        report.source("markdown");
        report.phase("reading");
        finishFirst();
        await first;
        return slot.current();
      },
      { preview: false }
    );
    expect(await second).toMatchObject({ phase: "reading" });
    expect(slot.current()).toBeNull();
  });
});
