import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, describe, expect, it } from "vitest";

import { makeTempDir } from "@mokun/core/test-support";
import { extractDocumentArtifact } from "../extract-artifact.js";
import { readDocumentWindow } from "../read-window.js";
import { parseRefAnchor } from "../../../utils/document-ref.js";

const STAGED = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../../../swift-gui/Mokun/Resources"
);
const PYTHON = path.join(STAGED, "python", "bin", "python3");
const previous = process.env.MOKUN_RESOURCES;
afterEach(() => {
  if (previous === undefined) delete process.env.MOKUN_RESOURCES;
  else process.env.MOKUN_RESOURCES = previous;
});

describe.skipIf(!existsSync(PYTHON))(
  ".numbers via the bundled numbers-parser (no Numbers app)",
  () => {
    it("reads every table as an addressed sheet", async () => {
      process.env.MOKUN_RESOURCES = STAGED;
      const dir = await makeTempDir("mokun-numbers-");
      const file = path.join(dir, "Budget.numbers");
      // numbers-parser writes real .numbers files — the fixture is built, not committed.
      execFileSync(PYTHON, [
        "-c",
        [
          "import sys",
          "from numbers_parser import Document",
          "doc = Document(num_header_rows=1)",
          "t = doc.sheets[0].tables[0]",
          "for r, row in enumerate([['Posten', '2025'], ['Lizenzen', 13800], ['Hardware', 7200]]):",
          "    for c, v in enumerate(row): t.write(r, c, v)",
          "doc.sheets[0].name = 'Kosten'",
          "doc.save(sys.argv[1])"
        ].join("\n"),
        file
      ]);
      const artifact = await extractDocumentArtifact(file);
      expect(artifact.extractionOutcome).toBe("complete");
      expect(artifact.units[0]!.title).toBe("Kosten");
      expect(artifact.text).toContain("Lizenzen");
      expect(
        readDocumentWindow(artifact, {
          file: "Budget.numbers",
          anchor: parseRefAnchor("Kosten!A2:B2")!
        })
      ).toMatch(/Lizenzen.*13,?800/);
    }, 120_000);
  }
);
