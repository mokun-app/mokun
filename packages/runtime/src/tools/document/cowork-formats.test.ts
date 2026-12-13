/**
 * Phase 12–13 formats next to the Phase 0 corpus: golden snapshots for the
 * deterministic readers (email, Outlook, PDF form, Numbers), content
 * assertions where the output depends on an engine (photo OCR, speech).
 */
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import { clearDocumentArtifactCache } from "./artifact-cache.js";
import { extractDocumentArtifact } from "./extract-artifact.js";
import { generateCoworkFormatFiles, type CoworkFormatFiles } from "./fixtures/cowork-formats.js";

const STAGED = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../../swift-gui/Mokun/Resources"
);
const previousResources = process.env.MOKUN_RESOURCES;
let corpus: CoworkFormatFiles;

beforeAll(async () => {
  clearDocumentArtifactCache();
  // The bundled Python (numbers-parser) when this checkout has it staged.
  if (existsSync(path.join(STAGED, "python"))) process.env.MOKUN_RESOURCES = STAGED;
  corpus = await generateCoworkFormatFiles(await makeTempDir("mokun-cowork-formats-"));
}, 120_000);

afterAll(() => {
  if (previousResources === undefined) delete process.env.MOKUN_RESOURCES;
  else process.env.MOKUN_RESOURCES = previousResources;
});

describe("new formats (golden)", () => {
  for (const key of ["eml", "msg", "form"] as const) {
    it(`${key} matches its golden extraction`, async () => {
      const artifact = await extractDocumentArtifact(corpus.files[key]);
      expect(artifact.extractionOutcome).toBe("complete");
      expect(artifact.text).toMatchSnapshot();
    });
  }

  it("email: the attachment is its own addressed unit, read as a table", async () => {
    const artifact = await extractDocumentArtifact(corpus.files.eml);
    expect(artifact.units.map((unit) => unit.ref)).toEqual(["msg=1", "msg=1&att=1"]);
    expect(artifact.units[1]!.text).toContain("| 2 | Serverwartung | 1.800,00 |");
  });

  it("photo: pixel size and date taken even when no text is on it", async () => {
    const artifact = await extractDocumentArtifact(corpus.files.photo);
    expect(artifact.text).toContain("300×150 · taken 2026-03-03 14:22");
  });

  it("password-protected PDF: says so instead of reading nothing", async () => {
    const artifact = await extractDocumentArtifact(corpus.files.locked);
    expect(artifact.extractionOutcome).toBe("unavailable");
    expect(artifact.error).toMatch(/password-protected/);
  });

  it("Numbers (bundled numbers-parser): one addressed sheet per table", async (ctx) => {
    if (!corpus.numbers) return ctx.skip();
    const artifact = await extractDocumentArtifact(corpus.numbers);
    expect(artifact.units.map((unit) => unit.ref)).toEqual(["Kalkulation!A1:B4"]);
    expect(artifact.text).toMatchSnapshot();
  });

  it("recording (macOS speech): timestamped transcript sections", async (ctx) => {
    if (!corpus.recording) return ctx.skip();
    const artifact = await extractDocumentArtifact(corpus.recording);
    if (artifact.extractionOutcome === "unavailable") return ctx.skip(); // no speech engine on this Mac
    expect(artifact.units[0]!.ref).toBe("t=00:00:00");
    expect(artifact.text).toMatch(/Wartungsvertrag/);
    expect(artifact.text).toMatch(/2[.,]?450/);
  }, 120_000);
});
